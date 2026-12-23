import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MigrationDefinition } from '../../src/core/ports/persistence-port';
import {
  ALL_MIGRATIONS,
  MigrationIntegrityError,
  SqliteDatabase,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';
import {
  computeMigrationChecksum,
  MigrationRunner,
} from '../../src/infrastructure/persistence/migration-runner';

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-control-test-'));
  tempDirs.push(dir);
  return join(dir, 'nested', 'agent-control.sqlite');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('SqlitePersistence e MigrationRunner', () => {
  it('cria banco em disco com WAL ativo, foreign_keys ON e aplica migracoes de forma idempotente', () => {
    const dbPath = createTempDbPath();
    const persistence = new SqlitePersistence(dbPath);

    try {
      // getHealth antes de migrate nao deve falhar nem criar schema_migrations.
      const beforeMigrate = persistence.getHealth();
      expect(beforeMigrate.healthy).toBe(false);
      expect(beforeMigrate.schemaVersion).toBe(0);
      expect(persistence.getAppliedMigrations()).toEqual([]);

      const firstRun = persistence.migrate(ALL_MIGRATIONS);
      expect(firstRun).toHaveLength(6);
      expect(firstRun.map((m) => m.version)).toEqual([1, 2, 3, 4, 5, 6]);

      const secondRun = persistence.migrate(ALL_MIGRATIONS);
      expect(secondRun).toHaveLength(0);

      const health = persistence.getHealth();
      expect(health).toEqual({
        engine: 'node:sqlite',
        journalMode: 'WAL',
        schemaVersion: 6,
        appliedMigrations: 6,
        healthy: true,
      });
    } finally {
      persistence.close();
    }

    // Verifica foreign_keys ON, índices compostos de consulta e erro ao usar apos close().
    const rawDb = new SqliteDatabase(dbPath);
    const fkRow = rawDb.connection.prepare('PRAGMA foreign_keys;').get() as {
      foreign_keys?: number;
    };
    expect(fkRow.foreign_keys).toBe(1);
    const planRows = rawDb.connection
      .prepare(
        "EXPLAIN QUERY PLAN SELECT id FROM events WHERE project_id = 'p1' AND type = 'tool.started' ORDER BY occurred_at ASC, rowid_seq ASC LIMIT 10;",
      )
      .all() as Array<{ detail?: string }>;
    expect(
      planRows.some((r) =>
        (r.detail ?? '').includes('idx_events_project_type_occ'),
      ),
    ).toBe(true);
    rawDb.close();
    expect(() => rawDb.getJournalMode()).toThrow();
  });

  it('normaliza CRLF e LF para gerar o mesmo checksum SHA-256 entre Windows e Linux', () => {
    const unixSql = 'CREATE TABLE sample (\n  id TEXT PRIMARY KEY\n);\n';
    const windowsSql =
      'CREATE TABLE sample (\r\n  id TEXT PRIMARY KEY\r\n);\r\n';
    expect(computeMigrationChecksum(windowsSql)).toBe(
      computeMigrationChecksum(unixSql),
    );
  });

  it('rejeita definicoes invalidas, migracao ausente no codigo e migracao fora de ordem', () => {
    const persistence = new SqlitePersistence(':memory:');
    try {
      expect(() =>
        persistence.migrate([{ version: 0, name: 'bad', sql: 'SELECT 1;' }]),
      ).toThrow(MigrationIntegrityError);
      expect(() =>
        persistence.migrate([
          { version: 1, name: 'a', sql: 'SELECT 1;' },
          { version: 1, name: 'b', sql: 'SELECT 1;' },
        ]),
      ).toThrow(MigrationIntegrityError);
      expect(() =>
        persistence.migrate([{ version: 1, name: '  ', sql: 'SELECT 1;' }]),
      ).toThrow(MigrationIntegrityError);
      expect(() =>
        persistence.migrate([{ version: 1, name: 'a', sql: '   ' }]),
      ).toThrow(MigrationIntegrityError);

      const v2: MigrationDefinition = {
        version: 2,
        name: '0002_only',
        sql: 'CREATE TABLE t2 (id TEXT PRIMARY KEY);',
      };
      persistence.migrate([v2]);

      // Migracao aplicada ausente no codigo.
      expect(() => persistence.migrate([])).toThrow(MigrationIntegrityError);

      // Migracao pendente com versao menor que a maior aplicada (v1 < v2).
      expect(() =>
        persistence.migrate([
          { version: 1, name: '0001_late', sql: 'CREATE TABLE t1 (id TEXT);' },
          v2,
        ]),
      ).toThrow(MigrationIntegrityError);
    } finally {
      persistence.close();
    }
  });

  it('executa rollback atomico quando uma migracao falha no meio', () => {
    const persistence = new SqlitePersistence(':memory:');
    const migrations: readonly MigrationDefinition[] = [
      ...ALL_MIGRATIONS,
      {
        version: 7,
        name: '0007_broken',
        sql: `
          CREATE TABLE partial_table (id TEXT PRIMARY KEY);
          INVALID SQL STATEMENT;
        `,
      },
    ];

    try {
      expect(() => persistence.migrate(migrations)).toThrow();
      expect(persistence.getAppliedMigrations()).toEqual([]);

      persistence.migrate([
        ...ALL_MIGRATIONS,
        {
          version: 7,
          name: '0007_fixed',
          sql: 'CREATE TABLE partial_table (id TEXT PRIMARY KEY);',
        },
      ]);
      expect(persistence.getHealth().schemaVersion).toBe(7);
    } finally {
      persistence.close();
    }
  });

  it('detecta adulteracao de migracao ja aplicada via checksum', () => {
    const dbPath = createTempDbPath();
    const initial = new SqlitePersistence(dbPath);
    try {
      initial.migrate(ALL_MIGRATIONS);
    } finally {
      initial.close();
    }

    const tampered: readonly MigrationDefinition[] = [
      {
        version: 1,
        name: '0001_initial_foundation',
        sql: 'CREATE TABLE projects (id TEXT PRIMARY KEY);',
      },
    ];

    const reopened = new SqlitePersistence(dbPath);
    try {
      expect(() => reopened.migrate(tampered)).toThrow(MigrationIntegrityError);
    } finally {
      reopened.close();
    }
  });

  it('persiste, atualiza (upsert), valida campos obrigatorios e protege contra SQL injection', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);

    try {
      expect(persistence.projects.findById('inexistente')).toBeNull();

      const injectionName = "demo'; DROP TABLE projects; --";
      persistence.projects.save({
        id: 'proj-1',
        name: injectionName,
        rootPath: '/workspace/demo',
        memoryLocation: 'project',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      });

      expect(persistence.projects.findById('proj-1')?.name).toBe(injectionName);

      // Upsert em ON CONFLICT(id).
      persistence.projects.save({
        id: 'proj-1',
        name: 'demo-atualizado',
        rootPath: '/workspace/demo',
        memoryLocation: 'central',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T01:00:00.000Z',
      });
      const updated = persistence.projects.findById('proj-1');
      expect(updated?.name).toBe('demo-atualizado');
      expect(updated?.memoryLocation).toBe('central');
      expect(persistence.projects.listAll()).toHaveLength(1);

      // Campos obrigatorios vazios (incluindo timestamps).
      expect(() =>
        persistence.projects.save({
          id: 'proj-bad',
          name: 'ok',
          rootPath: '/ok',
          memoryLocation: 'project',
          createdAt: '  ',
          updatedAt: '2026-12-18T00:00:00.000Z',
        }),
      ).toThrow();
      expect(() =>
        persistence.projects.save({
          id: 'proj-bad-2',
          name: 'ok',
          rootPath: '/ok-2',
          memoryLocation: 'project',
          createdAt: '2026-12-18T00:00:00.000Z',
          updatedAt: '',
        }),
      ).toThrow();

      // Unicidade de root_path.
      expect(() =>
        persistence.projects.save({
          id: 'proj-2',
          name: 'duplicado',
          rootPath: '/workspace/demo',
          memoryLocation: 'central',
          createdAt: '2026-12-18T00:00:00.000Z',
          updatedAt: '2026-12-18T00:00:00.000Z',
        }),
      ).toThrow();
    } finally {
      persistence.close();
    }
  });

  it('persiste e remove configuracoes de integracao em project_integrations', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      persistence.projects.save({
        id: 'proj-int',
        name: 'Int',
        rootPath: '/int',
        memoryLocation: 'project',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      });

      persistence.integrations.save({
        projectId: 'proj-int',
        harness: 'antigravity',
        enabled: true,
        detailProfile: 'detailed',
        enableDiagnosticRule: false,
        authorizedAt: '2026-12-18T02:00:00.000Z',
        updatedAt: '2026-12-18T02:00:00.000Z',
      });

      const found = persistence.integrations.findByProjectAndHarness(
        'proj-int',
        'antigravity',
      );
      expect(found?.detailProfile).toBe('detailed');
      expect(persistence.integrations.listByProject('proj-int')).toHaveLength(
        1,
      );

      persistence.integrations.deleteByProjectAndHarness(
        'proj-int',
        'antigravity',
      );
      expect(
        persistence.integrations.findByProjectAndHarness(
          'proj-int',
          'antigravity',
        ),
      ).toBeNull();
    } finally {
      persistence.close();
    }
  });

  it('usa todos os indices da migracao 0004 em EXPLAIN QUERY PLAN', () => {
    const db = new SqliteDatabase(':memory:');
    new MigrationRunner(db).run(ALL_MIGRATIONS);

    const readPlan = (sql: string, ...params: (string | number)[]): string => {
      const rows = db.connection
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...params) as { detail?: unknown }[];
      return rows
        .map((row) => (typeof row.detail === 'string' ? row.detail : ''))
        .join(' | ');
    };

    try {
      const planRowSeq = readPlan(
        `SELECT rowid_seq FROM events
         WHERE project_id = ? AND rowid_seq > ?
         ORDER BY rowid_seq ASC LIMIT ?`,
        'proj-1',
        0,
        50,
      );
      expect(planRowSeq).toContain('idx_events_project_rowseq');

      const planTypeOcc = readPlan(
        `SELECT rowid_seq FROM events
         WHERE project_id = ? AND type = ? AND occurred_at >= ?
         ORDER BY occurred_at ASC, rowid_seq ASC LIMIT ?`,
        'proj-1',
        'tool.started',
        '2026-12-19T00:00:00.000Z',
        50,
      );
      expect(planTypeOcc).toContain('idx_events_project_type_occ');

      const planSessionOcc = readPlan(
        `SELECT rowid_seq FROM events
         WHERE project_id = ? AND session_id = ? AND occurred_at >= ?
         ORDER BY occurred_at ASC, rowid_seq ASC LIMIT ?`,
        'proj-1',
        'sess-1',
        '2026-12-19T00:00:00.000Z',
        50,
      );
      expect(planSessionOcc).toContain('idx_events_project_session_occ');
    } finally {
      db.close();
    }
  });
});

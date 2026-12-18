import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MigrationDefinition } from '../../src/core/ports/persistence-port';
import {
  ALL_MIGRATIONS,
  MigrationIntegrityError,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';
import { computeMigrationChecksum } from '../../src/infrastructure/persistence/migration-runner';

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
  it('cria banco em disco com WAL ativo e aplica migracoes de forma idempotente', () => {
    const dbPath = createTempDbPath();
    const persistence = new SqlitePersistence(dbPath);

    try {
      const firstRun = persistence.migrate(ALL_MIGRATIONS);
      expect(firstRun).toHaveLength(1);
      expect(firstRun[0]?.version).toBe(1);
      expect(firstRun[0]?.name).toBe('0001_initial_foundation');

      const secondRun = persistence.migrate(ALL_MIGRATIONS);
      expect(secondRun).toHaveLength(0);

      const health = persistence.getHealth();
      expect(health).toEqual({
        engine: 'node:sqlite',
        journalMode: 'WAL',
        schemaVersion: 1,
        appliedMigrations: 1,
        healthy: true,
      });
    } finally {
      persistence.close();
    }
  });

  it('normaliza CRLF e LF para gerar o mesmo checksum SHA-256 entre Windows e Linux', () => {
    const unixSql = 'CREATE TABLE sample (\n  id TEXT PRIMARY KEY\n);\n';
    const windowsSql =
      'CREATE TABLE sample (\r\n  id TEXT PRIMARY KEY\r\n);\r\n';
    expect(computeMigrationChecksum(windowsSql)).toBe(
      computeMigrationChecksum(unixSql),
    );
  });

  it('executa rollback atomico quando uma migracao falha no meio', () => {
    const persistence = new SqlitePersistence(':memory:');
    const migrations: readonly MigrationDefinition[] = [
      ...ALL_MIGRATIONS,
      {
        version: 2,
        name: '0002_broken',
        sql: `
          CREATE TABLE partial_table (id TEXT PRIMARY KEY);
          INVALID SQL STATEMENT;
        `,
      },
    ];

    try {
      expect(() => persistence.migrate(migrations)).toThrow();
      const applied = persistence.getAppliedMigrations();
      expect(applied.map((item) => item.version)).toEqual([1]);

      // Uma nova migracao v2 valida deve conseguir criar partial_table sem conflito.
      persistence.migrate([
        ...ALL_MIGRATIONS,
        {
          version: 2,
          name: '0002_fixed',
          sql: 'CREATE TABLE partial_table (id TEXT PRIMARY KEY);',
        },
      ]);
      expect(persistence.getHealth().schemaVersion).toBe(2);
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

  it('persiste e consulta projetos com queries parametrizadas e unicidade de root_path', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const injectionName = "demo'; DROP TABLE projects; --";
      persistence.projects.save({
        id: 'proj-1',
        name: injectionName,
        rootPath: '/workspace/demo',
        memoryLocation: 'project',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      });

      const found = persistence.projects.findById('proj-1');
      expect(found?.name).toBe(injectionName);
      expect(persistence.projects.listAll()).toHaveLength(1);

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
});

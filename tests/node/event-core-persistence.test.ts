import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { CANONICAL_EVENT_TYPES } from '../../src/core/events';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import {
  ListProjectsUseCase,
  RegisterProjectUseCase,
} from '../../src/core/use-cases/manage-projects';
import {
  ListSessionsUseCase,
  QueryEventsUseCase,
} from '../../src/core/use-cases/query-events';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';
import { migration0001InitialFoundation } from '../../src/infrastructure/persistence/migrations/0001_initial_foundation';

const sha256 = (input: string): string =>
  createHash('sha256').update(input, 'utf8').digest('hex');

describe('EventCore persistence, sessions e cursors (Migration 0002)', () => {
  it('atualiza um banco antigo preservando projetos existentes', () => {
    const directory = mkdtempSync(join(tmpdir(), 'ac-upgrade-'));
    const dbPath = join(directory, 'test.sqlite');
    const persistence = new SqlitePersistence(dbPath);
    try {
      persistence.migrate([migration0001InitialFoundation]);
      // Grava com o esquema antigo: o repositório atual já exige as colunas novas.
      const raw = new DatabaseSync(dbPath);
      raw.exec(
        `INSERT INTO projects (id, name, root_path, created_at, updated_at)
         VALUES ('p-v1', 'Repo V1', '/repos/v1', '2026-12-18', '2026-12-18');`,
      );
      raw.close();

      const applied = persistence.migrate(ALL_MIGRATIONS);
      expect(applied.map((m) => m.version)).toEqual(
        ALL_MIGRATIONS.slice(1).map((m) => m.version),
      );

      const listed = new ListProjectsUseCase(persistence.projects).execute();
      expect(listed).toMatchObject([{ id: 'p-v1', rootPath: '/repos/v1' }]);
    } finally {
      persistence.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('deduplica eventos sem inflar session.eventCount e persiste cursor na mesma transacao', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256,
      ).execute({ name: 'Demo', rootPath: '/repos/demo' });

      const ingest = new IngestEventsUseCase(persistence, sha256);
      const rawBatch = [
        {
          nativeId: 'e-1',
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: project.id,
          sessionId: 'sess-1',
          occurredAt: '2026-12-18T02:00:00.000Z',
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: { title: 'Sessão principal' },
          fidelity: 'native',
        },
        {
          nativeId: 'e-1',
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: project.id,
          sessionId: 'sess-1',
          occurredAt: '2026-12-18T02:00:00.000Z',
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: { title: 'Sessão principal' },
          fidelity: 'native',
        },
        { invalid: true },
      ];

      const result = ingest.execute(rawBatch, {
        cursor: {
          sourceKey: 'antigravity:/log.jsonl',
          projectId: project.id,
          sourcePath: '/log.jsonl',
          byteOffset: 256,
          lineNumber: 2,
          fileSize: 256,
          updatedAt: '2026-12-18T02:00:01.000Z',
        },
      });

      expect(result.acceptedCount).toBe(1);
      expect(result.duplicateCount).toBe(1);
      expect(result.rejected).toHaveLength(1);

      const sessions = new ListSessionsUseCase(persistence.sessions).execute(
        project.id,
      );
      expect(sessions[0]?.eventCount).toBe(1);
      expect(sessions[0]?.observedLate).toBe(false);
      expect(sessions[0]?.title).toBe('Sessão principal');
      expect(
        persistence.cursors.findByKey('antigravity:/log.jsonl')?.byteOffset,
      ).toBe(256);
    } finally {
      persistence.close();
    }
  });

  it('marca sessao como observedLate e reconcilia quando session.started chega fora de ordem', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256,
      ).execute({ name: 'Late', rootPath: '/repos/late' });

      const ingest = new IngestEventsUseCase(persistence, sha256);
      ingest.execute([
        {
          nativeId: 'e-mid',
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: project.id,
          sessionId: 'sess-late',
          occurredAt: '2026-12-18T02:05:00.000Z',
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: { toolName: 'read_file', status: 'running' },
          fidelity: 'native',
        },
      ]);

      let session = persistence.sessions.findById('sess-late');
      expect(session?.observedLate).toBe(true);
      expect(session?.startedAt).toBeUndefined();
      expect(session?.eventCount).toBe(1);

      // session.started chega fora de ordem com timestamp anterior.
      ingest.execute([
        {
          nativeId: 'e-start',
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: project.id,
          sessionId: 'sess-late',
          occurredAt: '2026-12-18T02:00:00.000Z',
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        {
          nativeId: 'e-end',
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: project.id,
          sessionId: 'sess-late',
          occurredAt: '2026-12-18T02:10:00.000Z',
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: {},
          fidelity: 'native',
        },
      ]);

      session = persistence.sessions.findById('sess-late');
      expect(session?.observedLate).toBe(false);
      expect(session?.startedAt).toBe('2026-12-18T02:00:00.000Z');
      expect(session?.endedAt).toBe('2026-12-18T02:10:00.000Z');
      expect(session?.status).toBe('completed');
      expect(session?.firstEventAt).toBe('2026-12-18T02:00:00.000Z');
      expect(session?.lastEventAt).toBe('2026-12-18T02:10:00.000Z');
      expect(session?.eventCount).toBe(3);

      const query = new QueryEventsUseCase(persistence.events);
      const ordered = query.execute({ projectId: project.id });
      expect(ordered.map((r) => r.event.type)).toEqual([
        CANONICAL_EVENT_TYPES.SESSION_STARTED,
        CANONICAL_EVENT_TYPES.TOOL_STARTED,
        CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
      ]);

      const filtered = query.execute({
        projectId: project.id,
        type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
        limit: 9999,
      });
      expect(filtered).toHaveLength(1);
    } finally {
      persistence.close();
    }
  });

  it('bloqueia contaminacao cross-project de sessao, evita sessao fantasma e ordena offsets UTC', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const reg = new RegisterProjectUseCase(persistence.projects, sha256);
      const { project: projA } = reg.execute({ name: 'A', rootPath: '/a' });
      const { project: projB } = reg.execute({ name: 'B', rootPath: '/b' });

      const ingest = new IngestEventsUseCase(persistence, sha256, {
        redactMessageContent: true,
      });

      // Dois eventos com conteudo distinto no mesmo ms e redacao ativa nao podem colidir.
      const resA = ingest.execute([
        {
          id: 'shared-explicit-id',
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: projA.id,
          sessionId: 'sess-a',
          occurredAt: '2026-12-18T00:00:00-03:00', // 03:00Z
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          data: { direction: 'outbound', visibility: 'full', content: 'msg-1' },
          fidelity: 'native',
        },
        {
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: projA.id,
          sessionId: 'sess-a',
          occurredAt: '2026-12-18T00:00:00-03:00', // 03:00Z
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          data: { direction: 'outbound', visibility: 'full', content: 'msg-2' },
          fidelity: 'native',
        },
        {
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: projA.id,
          sessionId: 'sess-a',
          occurredAt: '2026-12-18T02:00:00Z', // anterior a 03:00Z!
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: { toolName: 'earlier', status: 'running' },
          fidelity: 'native',
        },
      ]);
      expect(resA.acceptedCount).toBe(3);

      // Tentativa de contaminar sess-a a partir de projB deve ser rejeitada.
      const resCross = ingest.execute([
        {
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: projB.id,
          sessionId: 'sess-a',
          occurredAt: '2026-12-18T04:00:00Z',
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: { toolName: 'hijack', status: 'running' },
          fidelity: 'native',
        },
        // ID explicito duplicado apontando para nova sessao nao deve criar sessao fantasma.
        {
          id: 'shared-explicit-id',
          source: { harness: 'antigravity', adapterVersion: '0.1.0' },
          projectId: projB.id,
          sessionId: 'sess-ghost',
          occurredAt: '2026-12-18T04:00:00Z',
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: { toolName: 'dup', status: 'running' },
          fidelity: 'native',
        },
      ]);
      expect(resCross.rejected[0]?.issues[0]?.code).toBe(
        'SESSION_PROJECT_MISMATCH',
      );
      expect(resCross.duplicateCount).toBe(1);
      expect(persistence.sessions.findById('sess-ghost')).toBeNull();
      expect(persistence.sessions.findById('sess-a')?.eventCount).toBe(3);

      const query = new QueryEventsUseCase(persistence.events);
      const ordered = query.execute({ projectId: projA.id, limit: Number.NaN });
      expect(ordered[0]?.event.type).toBe(CANONICAL_EVENT_TYPES.TOOL_STARTED);
      expect(ordered[0]?.event.occurredAt).toBe('2026-12-18T02:00:00.000Z');
      expect(ordered[1]?.event.data.visibility).toBe('redacted');
      expect(ordered[1]?.event.data.content).toBeUndefined();

      // Paginacao por afterRowSeq ordena por rowid_seq ASC.
      const page2 = query.execute({
        projectId: projA.id,
        afterRowSeq: 1,
        limit: 10,
      });
      expect(page2.map((r) => r.rowSeq)).toEqual([2, 3]);
    } finally {
      persistence.close();
    }
  });
});

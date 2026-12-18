import { createHash } from 'node:crypto';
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
  it('faz upgrade v1 -> v2 preservando projetos existentes', () => {
    const persistence = new SqlitePersistence(':memory:');
    try {
      persistence.migrate([migration0001InitialFoundation]);
      const register = new RegisterProjectUseCase(persistence.projects, sha256);
      const { project, created } = register.execute({
        name: 'Repo V1',
        rootPath: '/repos/v1',
      });
      expect(created).toBe(true);

      const applied = persistence.migrate(ALL_MIGRATIONS);
      expect(applied.map((m) => m.version)).toEqual([2]);

      const listed = new ListProjectsUseCase(persistence.projects).execute();
      expect(listed.map((p) => p.id)).toEqual([project.id]);
    } finally {
      persistence.close();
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
});

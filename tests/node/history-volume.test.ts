import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CanonicalEvent } from '../../src/core/events/canonical-event';
import {
  CompareSessionsUseCase,
  DeleteHistorySessionUseCase,
  GetProjectHistoryOverviewUseCase,
  SearchHistoryEventsUseCase,
} from '../../src/core/use-cases/history-analytics';
import {
  exportProjectHistoryJsonToPath,
  inspectSqliteStorageBytes,
  SafeExportError,
  writeSafeExportFile,
} from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ac-history-vol-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('history analytics volume, search, streaming export, and deletion', () => {
  it('handles 12,300 events across 60 sessions within budget, escapes LIKE, exports JSON, and deletes without orphans', () => {
    const dir = createTempDir();
    const dbPath = join(dir, 'agent-control.sqlite');
    const persistence = new SqlitePersistence(dbPath);
    try {
      persistence.migrate(ALL_MIGRATIONS);

      const project = {
        id: 'proj-vol',
        name: 'VolumeDemo',
        rootPath: '/repos/volume-demo',
        memoryLocation: 'project' as const,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      };
      persistence.projects.save(project);

      const SESSION_COUNT = 60;
      const EVENTS_PER_SESSION = 200; // 12,000 session events
      const UNASSIGNED_COUNT = 300; // + 300 filesystem events = 12,300 total
      const baseEpoch = Date.parse('2026-12-10T00:00:00.000Z');

      persistence.runInTransaction(() => {
        let seq = 0;
        for (let s = 0; s < SESSION_COUNT; s += 1) {
          const sessionId = `sess-${String(s).padStart(3, '0')}`;
          const startIso = new Date(baseEpoch + s * 60_000).toISOString();
          const endIso = new Date(
            baseEpoch + s * 60_000 + 30_000,
          ).toISOString();
          const isFailed = s % 10 === 0;
          const isLate = s % 15 === 0;

          persistence.sessions.save({
            id: sessionId,
            projectId: project.id,
            harness: 'antigravity',
            title: `Run ${s}`,
            status: isFailed ? 'failed' : 'completed',
            startedAt: isLate ? undefined : startIso,
            endedAt: isLate ? undefined : endIso,
            observedLate: isLate,
            firstEventAt: startIso,
            lastEventAt: endIso,
            eventCount: EVENTS_PER_SESSION,
            createdAt: startIso,
            updatedAt: endIso,
          });

          // 100 tool pairs = 200 events per session
          for (let i = 0; i < 100; i += 1) {
            const corr = `${sessionId}-call-${i}`;
            const toolName =
              i % 5 === 0
                ? 'run_command'
                : i % 5 === 1
                  ? 'runXcommand'
                  : 'read_file';
            const t0 = new Date(baseEpoch + s * 60_000 + i * 200).toISOString();
            const t1 = new Date(
              baseEpoch + s * 60_000 + i * 200 + 100,
            ).toISOString();

            const startEv: CanonicalEvent = {
              id: `ev-${++seq}`,
              schemaVersion: 1,
              source: { harness: 'antigravity', adapterVersion: '1.0.0' },
              projectId: project.id,
              sessionId,
              occurredAt: t0,
              receivedAt: t0,
              correlationId: corr,
              actor: { id: sessionId, kind: 'agent', label: 'Main' },
              type: 'tool.started',
              data: { toolName },
              fidelity: 'native',
            };
            persistence.events.insertIfAbsent(startEv, startEv.id);

            const failThis = isFailed && i === 0;
            const endEv: CanonicalEvent = {
              id: `ev-${++seq}`,
              schemaVersion: 1,
              source: { harness: 'antigravity', adapterVersion: '1.0.0' },
              projectId: project.id,
              sessionId,
              occurredAt: t1,
              receivedAt: t1,
              correlationId: corr,
              actor: { id: sessionId, kind: 'agent', label: 'Main' },
              type: failThis ? 'tool.failed' : 'tool.completed',
              data: failThis
                ? { toolName, message: '100% reproducible exit 1' }
                : { toolName },
              fidelity: 'native',
            };
            persistence.events.insertIfAbsent(endEv, endEv.id);
          }
        }

        for (let u = 0; u < UNASSIGNED_COUNT; u += 1) {
          const ts = new Date(baseEpoch + u * 1000).toISOString();
          const ev: CanonicalEvent = {
            id: `ev-fs-${u}`,
            schemaVersion: 1,
            source: { harness: 'filesystem', adapterVersion: '1.0.0' },
            projectId: project.id,
            occurredAt: ts,
            receivedAt: ts,
            type: 'file.modified',
            data: { path: `src/file-${u}.ts` },
            fidelity: 'native',
          };
          persistence.events.insertIfAbsent(ev, ev.id);
        }
      });

      // 1. Overview over all 12,300 events
      const overviewUc = new GetProjectHistoryOverviewUseCase(
        persistence.projects,
        persistence.sessions,
        persistence.history,
      );
      const tStart = performance.now();
      const overview = overviewUc.execute({ projectId: project.id });
      const elapsedMs = performance.now() - tStart;

      expect(overview.isTruncated).toBe(false);
      expect(overview.analyzedEventCount).toBe(12_300);
      expect(overview.totalSessionsInProject).toBe(60);
      expect(overview.failedSessions).toBe(6);
      expect(overview.completedSessions).toBe(54);
      expect(overview.unassignedEventCount).toBe(300);
      expect(overview.unassignedFileChangeCount).toBe(300);
      expect(overview.totalToolInvocations).toBe(6_000);
      expect(overview.totalToolFailures).toBe(6);
      const runCmd = overview.tools.find((t) => t.toolName === 'run_command');
      expect(runCmd?.invocations).toBe(1_200);
      expect(runCmd?.measuredCount).toBe(1_200);
      expect(runCmd?.avgDurationMs).toBe(100);
      expect(elapsedMs).toBeLessThan(2_000);

      // 2. Truncation ceiling preserves NEWEST events and date filter eliminates truncation
      const truncatedUc = new GetProjectHistoryOverviewUseCase(
        persistence.projects,
        persistence.sessions,
        persistence.history,
        { maxEvents: 1_000 },
      );
      const truncated = truncatedUc.execute({ projectId: project.id });
      expect(truncated.isTruncated).toBe(true);
      expect(truncated.analyzedEventCount).toBe(1_000);
      const newestSession = truncated.sessions.find(
        (s) => s.session.id === 'sess-059',
      );
      expect(newestSession?.toolInvocationCount).toBe(100);
      const oldestSession = truncated.sessions.find(
        (s) => s.session.id === 'sess-000',
      );
      expect(oldestSession?.eventsOmittedByTruncation).toBe(true);

      // Date filter for a tight recent window eliminates truncation
      const recentWindow = truncatedUc.execute({
        projectId: project.id,
        fromDate: '2026-12-10T00:57:00.000Z',
        toDate: '2026-12-10T01:05:00.000Z',
      });
      expect(recentWindow.isTruncated).toBe(false);
      expect(recentWindow.matchingSessionCount).toBe(3);

      // 3. Search with literal `_` and `%` (must NOT match runXcommand or non-100%)
      const searchUc = new SearchHistoryEventsUseCase(
        persistence.projects,
        persistence.history,
      );
      const underscoreRes = searchUc.execute({
        projectId: project.id,
        query: 'run_command',
        limit: 50,
        offset: 0,
      });
      expect(underscoreRes.totalMatching).toBe(2_400); // 1,200 pairs * 2 events
      expect(underscoreRes.events).toHaveLength(50);
      expect(underscoreRes.hasMore).toBe(true);

      const percentRes = searchUc.execute({
        projectId: project.id,
        query: '100%',
        limit: 50,
      });
      expect(percentRes.totalMatching).toBe(6);

      // 4. Compare A vs B
      const compareUc = new CompareSessionsUseCase(
        persistence.projects,
        persistence.sessions,
        persistence.history,
      );
      const comp = compareUc.execute({
        projectId: project.id,
        baseSessionId: 'sess-001',
        candidateSessionId: 'sess-000',
      });
      expect(comp.deltas.toolFailureDelta).toBe(1);
      expect(comp.caveats.length).toBeGreaterThan(0);

      // 5. Storage info
      const bytes = inspectSqliteStorageBytes(persistence.dbFilePath);
      expect(bytes.totalSqliteBytes).toBeGreaterThan(0);

      // 6. Streaming JSON export + `.git` block
      const exportPath = join(dir, 'backup.json');
      const exported = exportProjectHistoryJsonToPath({
        destAbsPath: exportPath,
        project,
        sessions: persistence.sessions.listByProject(project.id),
        eventBatches: persistence.history.iterateProjectEvents(project.id, 500),
      });
      expect(exported.sessionCount).toBe(60);
      expect(exported.eventCount).toBe(12_300);
      const parsed = JSON.parse(readFileSync(exportPath, 'utf8')) as {
        sessions: unknown[];
        events: unknown[];
      };
      expect(parsed.sessions).toHaveLength(60);
      expect(parsed.events).toHaveLength(12_300);

      const gitDir = join(dir, '.git');
      mkdirSync(gitDir);
      expect(() =>
        exportProjectHistoryJsonToPath({
          destAbsPath: join(gitDir, 'evil.json'),
          project,
          sessions: [],
          eventBatches: [],
        }),
      ).toThrow(SafeExportError);

      // Atomic export preserves existing file on write failure and cleans temp file
      const atomicPath = join(dir, 'atomic.json');
      writeFileSync(atomicPath, '{"keep":true}', 'utf8');
      expect(() =>
        writeSafeExportFile(atomicPath, '.json', () => {
          throw new Error('ENOSPC simulated');
        }),
      ).toThrow('ENOSPC simulated');
      expect(readFileSync(atomicPath, 'utf8')).toBe('{"keep":true}');
      expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toHaveLength(
        0,
      );

      // 7. Atomic session delete removes all 200 events with zero orphans
      const deleteUc = new DeleteHistorySessionUseCase(
        persistence.projects,
        persistence.sessions,
        persistence.history,
      );
      const delRes = deleteUc.execute(project.id, 'sess-000');
      expect(delRes).toEqual({ removed: true, deletedEvents: 200 });
      expect(persistence.sessions.findById('sess-000')).toBeNull();
      const countsAfter = persistence.history.getStorageCounts(project.id);
      expect(countsAfter.projectSessions).toBe(59);
      expect(countsAfter.projectEvents).toBe(12_100);
      const unassignedAfter = searchUc.execute({
        projectId: project.id,
        sessionId: '__unassigned__',
        limit: 1,
      });
      expect(unassignedAfter.totalMatching).toBe(300);
    } finally {
      persistence.close();
    }
  });
});

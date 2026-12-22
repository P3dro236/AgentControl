import { describe, expect, it } from 'vitest';
import type { PersistedEvent } from '../../src/core/domain/event-query';
import {
  buildProjectAnalyticsOverview,
  compareSessionExecutions,
  computeSessionDuration,
  formatDurationMs,
  normalizeHistoryDateRange,
  toAnalyticsEventFact,
} from '../../src/core/domain/history-analytics';
import type { SessionRecord } from '../../src/core/domain/session';

function makeSession(
  overrides: Partial<SessionRecord> & { id: string },
): SessionRecord {
  return {
    projectId: 'p1',
    harness: 'antigravity',
    status: 'completed',
    observedLate: false,
    firstEventAt: '2026-12-18T10:00:00.000Z',
    lastEventAt: '2026-12-18T10:01:00.000Z',
    eventCount: 2,
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:01:00.000Z',
    ...overrides,
  };
}

function makeEvent(
  rowSeq: number,
  overrides: Partial<PersistedEvent['event']> & { id: string; type: string },
) {
  return toAnalyticsEventFact({
    rowSeq,
    dedupKey: `dk-${rowSeq}`,
    event: {
      schemaVersion: 1,
      source: { harness: 'antigravity', adapterVersion: '1.0.0' },
      projectId: 'p1',
      occurredAt: '2026-12-18T10:00:05.000Z',
      receivedAt: '2026-12-18T10:00:05.000Z',
      data: {},
      fidelity: 'native',
      ...overrides,
    },
  });
}

describe('history-analytics domain', () => {
  it('classifies session duration as native, elapsed_active, or observed_span', () => {
    expect(
      computeSessionDuration(
        makeSession({
          id: 's1',
          status: 'completed',
          startedAt: '2026-12-18T10:00:00.000Z',
          endedAt: '2026-12-18T10:02:30.000Z',
        }),
      ),
    ).toEqual({ durationMs: 150_000, durationKind: 'native' });

    expect(
      computeSessionDuration(
        makeSession({
          id: 's2',
          status: 'running',
          startedAt: '2026-12-18T10:00:00.000Z',
          lastEventAt: '2026-12-18T10:00:45.000Z',
        }),
      ),
    ).toEqual({ durationMs: 45_000, durationKind: 'elapsed_active' });

    expect(
      computeSessionDuration(
        makeSession({
          id: 's3',
          status: 'completed',
          observedLate: true,
          firstEventAt: '2026-12-18T10:00:10.000Z',
          lastEventAt: '2026-12-18T10:00:30.000Z',
        }),
      ),
    ).toEqual({ durationMs: 20_000, durationKind: 'observed_span' });
  });

  it('normalizes YYYY-MM-DD date ranges and rejects inverted ranges', () => {
    expect(normalizeHistoryDateRange('2026-12-10', '2026-12-18')).toEqual({
      ok: true,
      fromIso: '2026-12-10T00:00:00.000Z',
      toIso: '2026-12-18T23:59:59.999Z',
    });
    expect(normalizeHistoryDateRange('2026-12-20', '2026-12-10')).toMatchObject(
      {
        ok: false,
      },
    );
    expect(normalizeHistoryDateRange('2026-02-30')).toMatchObject({
      ok: false,
    });
    expect(formatDurationMs(59_960)).toBe('1m 0s');
    expect(formatDurationMs(119_600)).toBe('2m 0s');
  });

  it('correlates tools without fabricating 0ms latency when startedAt is missing', () => {
    const s1 = makeSession({
      id: 's1',
      title: 'Sessão A',
      startedAt: '2026-12-18T10:00:00.000Z',
      endedAt: '2026-12-18T10:01:00.000Z',
      eventCount: 4,
    });
    const facts = [
      makeEvent(1, {
        id: 'e1',
        sessionId: 's1',
        correlationId: 'c1',
        type: 'tool.started',
        occurredAt: '2026-12-18T10:00:01.000Z',
        data: { toolName: 'run_command' },
      }),
      makeEvent(2, {
        id: 'e2',
        sessionId: 's1',
        correlationId: 'c1',
        type: 'tool.completed',
        occurredAt: '2026-12-18T10:00:03.500Z',
        data: { toolName: 'run_command' },
      }),
      makeEvent(3, {
        id: 'e3',
        sessionId: 's1',
        type: 'tool.failed',
        occurredAt: '2026-12-18T10:00:05.000Z',
        data: { toolName: 'run_command', message: 'exit 1' },
      }),
      makeEvent(4, {
        id: 'e4',
        type: 'file.modified',
        source: { harness: 'filesystem', adapterVersion: '1.0.0' },
        data: { path: 'src/index.ts' },
      }),
    ];

    const overview = buildProjectAnalyticsOverview({
      projectId: 'p1',
      projectName: 'Demo',
      sessions: [s1],
      eventFacts: facts,
      filter: { projectId: 'p1' },
      isTruncated: false,
      generatedAt: '2026-12-18T12:00:00.000Z',
    });

    expect(overview.unassignedEventCount).toBe(1);
    expect(overview.unassignedFileChangeCount).toBe(1);
    const runCmd = overview.tools.find((t) => t.toolName === 'run_command');
    expect(runCmd).toMatchObject({
      invocations: 2,
      succeeded: 1,
      failed: 1,
      measuredCount: 1,
      avgDurationMs: 2500,
      maxDurationMs: 2500,
      failureRate: 0.5,
    });
    expect(overview.improvementRecommendations[0]?.priority).toBe('alta');
    expect(overview.markdownReport).toContain('Plano de Melhoria');
    expect(overview.markdownReport).toContain('tokens e custo estimado');
  });

  it('compares two sessions with deltas, file overlap, caveats, and regression plan', () => {
    const base = makeSession({
      id: 's-base',
      startedAt: '2026-12-18T09:00:00.000Z',
      endedAt: '2026-12-18T09:00:10.000Z',
      eventCount: 2,
    });
    const cand = makeSession({
      id: 's-cand',
      observedLate: true,
      startedAt: '2026-12-18T10:00:00.000Z',
      endedAt: '2026-12-18T10:00:25.000Z',
      eventCount: 4,
    });
    const report = compareSessionExecutions({
      projectId: 'p1',
      projectName: 'Demo',
      baseSession: base,
      baseFacts: [
        makeEvent(1, {
          id: 'b1',
          sessionId: 's-base',
          type: 'tool.completed',
          data: { toolName: 'read_file' },
        }),
        makeEvent(2, {
          id: 'b2',
          sessionId: 's-base',
          type: 'file.modified',
          data: { path: 'src/a.ts' },
        }),
      ],
      candidateSession: cand,
      candidateFacts: [
        makeEvent(3, {
          id: 'c1',
          sessionId: 's-cand',
          type: 'tool.failed',
          data: { toolName: 'run_command', message: 'boom' },
        }),
        makeEvent(4, {
          id: 'c2',
          sessionId: 's-cand',
          type: 'file.modified',
          data: { path: 'src/a.ts' },
        }),
        makeEvent(5, {
          id: 'c3',
          sessionId: 's-cand',
          type: 'file.created',
          data: { path: 'src/b.ts' },
        }),
      ],
    });

    expect(report.deltas.durationDeltaMs).toBe(15_000);
    expect(report.deltas.toolFailureDelta).toBe(1);
    expect(report.files).toEqual({
      shared: ['src/a.ts'],
      onlyBase: [],
      onlyCandidate: ['src/b.ts'],
    });
    expect(report.caveats.length).toBeGreaterThan(0);
    expect(
      report.recommendations.some((r) => r.id === 'compare-tool-regression'),
    ).toBe(true);
  });

  it('produces an honest clean recommendation when there are no failures', () => {
    const overview = buildProjectAnalyticsOverview({
      projectId: 'p1',
      projectName: 'Demo',
      sessions: [
        makeSession({
          id: 's-ok',
          startedAt: '2026-12-18T10:00:00.000Z',
          endedAt: '2026-12-18T10:00:05.000Z',
        }),
      ],
      eventFacts: [
        makeEvent(1, {
          id: 'ok1',
          sessionId: 's-ok',
          type: 'tool.completed',
          data: { toolName: 'read_file' },
        }),
      ],
      filter: { projectId: 'p1' },
      isTruncated: false,
    });
    expect(overview.improvementRecommendations).toHaveLength(1);
    expect(overview.improvementRecommendations[0]?.id).toBe('clean-scope');
  });

  it('M-09: rejeita rollover ISO invalido, detecta truncamento parcial no overview e propaga truncamento na comparacao', () => {
    expect(
      normalizeHistoryDateRange('2026-02-30T10:00:00Z', undefined).ok,
    ).toBe(false);
    expect(
      normalizeHistoryDateRange('2026-12-19T12:00:00Z', '2026-12-19T10:00:00Z')
        .ok,
    ).toBe(false);

    const partialSession = makeSession({
      id: 's-partial',
      eventCount: 10,
      startedAt: '2026-12-18T10:00:00.000Z',
      endedAt: '2026-12-18T10:00:05.000Z',
    });
    const oneFact = makeEvent(1, {
      id: 'pf-1',
      sessionId: 's-partial',
      type: 'tool.completed',
      data: { toolName: 'read_file' },
    });
    const overview = buildProjectAnalyticsOverview({
      projectId: 'p1',
      projectName: 'Demo',
      sessions: [partialSession],
      eventFacts: [oneFact],
      filter: { projectId: 'p1' },
      isTruncated: true,
    });
    expect(overview.sessions[0]?.eventsOmittedByTruncation).toBe(true);

    const comp = compareSessionExecutions({
      projectId: 'p1',
      projectName: 'Demo',
      baseSession: partialSession,
      baseFacts: [oneFact],
      candidateSession: makeSession({ id: 's-ok', eventCount: 1 }),
      candidateFacts: [
        makeEvent(2, { id: 'c-1', sessionId: 's-ok', type: 'tool.completed' }),
      ],
      isTruncatedBase: true,
      isTruncatedCandidate: false,
    });
    expect(comp.base.eventsOmittedByTruncation).toBe(true);
    expect(comp.candidate.eventsOmittedByTruncation).toBeFalsy();
  });
});

import { describe, expect, it } from 'vitest';
import {
  GRAPH_LAYOUT_IDS,
  type SessionGraphModel,
} from '../../src/core/domain/session-graph';
import { computePositionedGraph } from '../../src/modules/graph/graph-layouts';

const SAMPLE_GRAPH: SessionGraphModel = {
  projectId: 'p1',
  session: {
    id: 'main-agent',
    projectId: 'p1',
    harness: 'antigravity',
    status: 'running',
    observedLate: false,
    firstEventAt: '2026-12-18T10:00:00.000Z',
    lastEventAt: '2026-12-18T10:00:10.000Z',
    eventCount: 5,
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:00:10.000Z',
  },
  state: 'active',
  incompleteDataReasons: [],
  isTruncated: false,
  actors: [
    {
      id: 'user',
      kind: 'user',
      label: 'Usuário',
      status: 'completed',
      fidelity: 'native',
      isActive: false,
      observedLate: false,
      firstSeenAt: '2026-12-18T10:00:00.000Z',
      lastSeenAt: '2026-12-18T10:00:00.000Z',
      messageSentCount: 1,
      messageReceivedCount: 0,
      toolInvocationCount: 0,
      failedToolCount: 0,
      touchedFileCount: 0,
    },
    {
      id: 'main-agent',
      kind: 'agent',
      label: 'Agente principal',
      status: 'running',
      phase: 'execution',
      fidelity: 'native',
      isActive: true,
      observedLate: false,
      firstSeenAt: '2026-12-18T10:00:00.000Z',
      lastSeenAt: '2026-12-18T10:00:10.000Z',
      messageSentCount: 1,
      messageReceivedCount: 2,
      toolInvocationCount: 1,
      failedToolCount: 0,
      touchedFileCount: 1,
    },
    {
      id: 'sub-1',
      kind: 'subagent',
      label: 'Reviewer',
      parentAgentId: 'main-agent',
      status: 'running',
      fidelity: 'native',
      isActive: false,
      observedLate: false,
      firstSeenAt: '2026-12-18T10:00:03.000Z',
      lastSeenAt: '2026-12-18T10:00:09.000Z',
      messageSentCount: 1,
      messageReceivedCount: 1,
      toolInvocationCount: 0,
      failedToolCount: 0,
      touchedFileCount: 0,
    },
  ],
  tools: [
    {
      id: 'tool:main-agent:run_command',
      agentId: 'main-agent',
      toolName: 'run_command',
      invocationCount: 1,
      runningCount: 0,
      succeededCount: 1,
      failedCount: 0,
      latestStatus: 'succeeded',
      lastInvokedAt: '2026-12-18T10:00:02.000Z',
      fidelity: 'native',
      invocations: [],
    },
  ],
  edges: [
    {
      id: 'edge:main-agent->sub-1',
      fromNodeId: 'main-agent',
      toNodeId: 'sub-1',
      hasOppositePair: true,
      isReturnFlow: false,
      hasDelegation: true,
      messageCount: 1,
      latestAt: '2026-12-18T10:00:03.000Z',
      isActive: false,
      fidelity: 'native',
      messageIds: ['m1'],
    },
    {
      id: 'edge:sub-1->main-agent',
      fromNodeId: 'sub-1',
      toNodeId: 'main-agent',
      hasOppositePair: true,
      isReturnFlow: true,
      hasDelegation: false,
      messageCount: 1,
      latestAt: '2026-12-18T10:00:09.000Z',
      isActive: true,
      fidelity: 'native',
      messageIds: ['m2'],
    },
  ],
  messages: [
    {
      id: 'm1',
      eventId: 'e1',
      fromNodeId: 'main-agent',
      toNodeId: 'sub-1',
      direction: 'outbound',
      kind: 'delegation',
      occurredAt: '2026-12-18T10:00:03.000Z',
      visibility: 'summary',
      fidelity: 'native',
    },
    {
      id: 'm2',
      eventId: 'e2',
      fromNodeId: 'sub-1',
      toNodeId: 'main-agent',
      direction: 'inbound',
      kind: 'message',
      occurredAt: '2026-12-18T10:00:09.000Z',
      visibility: 'summary',
      fidelity: 'native',
    },
  ],
  fileChanges: [],
  timeline: [],
};

describe('computePositionedGraph (3 layouts)', () => {
  it('produz coordenadas finitas e caminhos distintos para ida e volta em todos os layouts', () => {
    for (const layout of GRAPH_LAYOUT_IDS) {
      const scene = computePositionedGraph(SAMPLE_GRAPH, layout);
      expect(Number.isFinite(scene.width) && scene.width > 0).toBe(true);
      expect(Number.isFinite(scene.height) && scene.height > 0).toBe(true);
      expect(scene.actors).toHaveLength(3);
      expect(scene.tools).toHaveLength(1);
      expect(scene.tethers).toHaveLength(1);
      expect(scene.edges).toHaveLength(2);

      for (const box of scene.actors) {
        expect(Number.isFinite(box.x) && Number.isFinite(box.y)).toBe(true);
      }
      const paths = new Set(scene.edges.map((e) => e.d));
      expect(paths.size).toBe(2);

      // Pares bidirecionais devem ter rotulos/curvas geometricamente separados.
      const [e0, e1] = scene.edges;
      if (e0 && e1 && (layout === 'hierarchy' || layout === 'radial')) {
        expect(
          Math.hypot(e0.labelX - e1.labelX, e0.labelY - e1.labelY),
        ).toBeGreaterThan(10);
      }

      if (layout === 'swimlanes') {
        expect(scene.lifelines).toHaveLength(3);
      } else {
        expect(scene.lifelines).toHaveLength(0);
      }
    }
  });

  it('retorna cena vazia valida quando nao ha atores', () => {
    const empty: SessionGraphModel = {
      ...SAMPLE_GRAPH,
      state: 'empty',
      actors: [],
      tools: [],
      edges: [],
      messages: [],
    };
    const scene = computePositionedGraph(empty, 'hierarchy');
    expect(scene.actors).toEqual([]);
    expect(scene.width).toBeGreaterThan(0);
    expect(scene.height).toBeGreaterThan(0);
  });
});

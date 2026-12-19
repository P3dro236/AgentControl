import { describe, expect, it } from 'vitest';
import {
  GRAPH_LAYOUT_IDS,
  type SessionGraphModel,
} from '../../src/core/domain/session-graph';
import {
  actorPositionKey,
  applyPositionOverrides,
  computeAlignmentSnap,
  computePositionedGraph,
  GRAPH_GRID_SNAP,
  resolveDragCollisionOverrides,
  snapToGrid,
  toolPositionKey,
} from '../../src/modules/graph/graph-layouts';
import {
  hasOwnScope,
  MAX_STORED_SCOPES,
  sanitizeStoredPositions,
} from '../../src/modules/graph/graph-position-storage';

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

describe('computePositionedGraph (2 layouts)', () => {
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
      if (e0 && e1) {
        expect(
          Math.hypot(e0.labelX - e1.labelX, e0.labelY - e1.labelY),
        ).toBeGreaterThan(10);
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

  it('evita sobreposicao entre atores e ferramentas em grafo denso nos 2 layouts', () => {
    const subagents = Array.from({ length: 6 }, (_, i) => ({
      id: `sub-${i + 1}`,
      kind: 'subagent' as const,
      label: `Subagente ${i + 1}`,
      parentAgentId: 'main-agent',
      status: 'running' as const,
      fidelity: 'native' as const,
      isActive: i === 0,
      observedLate: false,
      firstSeenAt: '2026-12-18T10:00:01.000Z',
      lastSeenAt: '2026-12-18T10:00:10.000Z',
      messageSentCount: 1,
      messageReceivedCount: 1,
      toolInvocationCount: 1,
      failedToolCount: 0,
      touchedFileCount: 0,
    }));

    const tools = Array.from({ length: 12 }, (_, i) => {
      const ownerId = i < 6 ? 'main-agent' : `sub-${i - 5}`;
      return {
        id: `tool:${ownerId}:t${i + 1}`,
        agentId: ownerId,
        toolName: `tool_${i + 1}`,
        invocationCount: 1,
        runningCount: 0,
        succeededCount: 1,
        failedCount: 0,
        latestStatus: 'succeeded' as const,
        lastInvokedAt: '2026-12-18T10:00:05.000Z',
        fidelity: 'native' as const,
        invocations: [],
      };
    });

    const edges = subagents.flatMap((sub, i) => [
      {
        id: `edge:main->${sub.id}`,
        fromNodeId: 'main-agent',
        toNodeId: sub.id,
        hasOppositePair: true,
        isReturnFlow: false,
        hasDelegation: true,
        messageCount: 1,
        latestAt: `2026-12-18T10:00:0${(i % 9) + 1}.000Z`,
        isActive: i === 0,
        fidelity: 'native' as const,
        messageIds: [`m-out-${i}`],
      },
      {
        id: `edge:${sub.id}->main`,
        fromNodeId: sub.id,
        toNodeId: 'main-agent',
        hasOppositePair: true,
        isReturnFlow: true,
        hasDelegation: false,
        messageCount: 1,
        latestAt: `2026-12-18T10:00:0${(i % 9) + 1}.000Z`,
        isActive: false,
        fidelity: 'native' as const,
        messageIds: [`m-in-${i}`],
      },
    ]);

    const denseGraph: SessionGraphModel = {
      ...SAMPLE_GRAPH,
      actors: [...SAMPLE_GRAPH.actors.slice(0, 2), ...subagents],
      tools,
      edges,
      messages: edges.map((e, i) => ({
        id: `msg-${i}`,
        eventId: `ev-${i}`,
        fromNodeId: e.fromNodeId,
        toNodeId: e.toNodeId,
        direction: e.isReturnFlow ? 'inbound' : 'outbound',
        kind: e.hasDelegation ? 'delegation' : 'message',
        occurredAt: e.latestAt,
        visibility: 'summary',
        fidelity: 'native',
      })),
    };

    for (const layout of GRAPH_LAYOUT_IDS) {
      const scene = computePositionedGraph(denseGraph, layout);
      const boxes = [
        ...scene.actors.map((a) => ({ id: a.actor.id, ...a })),
        ...scene.tools.map((t) => ({ id: t.tool.id, ...t })),
      ];

      for (let i = 0; i < boxes.length; i += 1) {
        const a = boxes[i];
        if (!a) {
          continue;
        }
        for (let j = i + 1; j < boxes.length; j += 1) {
          const b = boxes[j];
          if (!b) {
            continue;
          }
          const overlapX =
            Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const overlapY =
            Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          const overlaps = overlapX > 0 && overlapY > 0;
          expect(overlaps, `layout=${layout}: ${a.id} sobrepos ${b.id}`).toBe(
            false,
          );
        }
      }
    }
  });

  it('aplica overrides de posicao movendo ferramentas filhas e recalculando arestas', () => {
    const baseHierarchy = computePositionedGraph(SAMPLE_GRAPH, 'hierarchy');
    const mainActor = baseHierarchy.actors.find(
      (a) => a.actor.id === 'main-agent',
    );
    const mainTool = baseHierarchy.tools.find(
      (t) => t.tool.agentId === 'main-agent',
    );
    const baseEdge = baseHierarchy.edges.find(
      (e) => e.fromNodeId === 'main-agent',
    );
    if (!mainActor || !mainTool || !baseEdge) {
      throw new Error('Cena base incompleta para teste de overrides');
    }

    const moved = applyPositionOverrides(baseHierarchy, {
      [actorPositionKey('main-agent')]: {
        x: mainActor.x + 160,
        y: mainActor.y + 80,
      },
    });
    const movedActor = moved.actors.find((a) => a.actor.id === 'main-agent');
    const movedTool = moved.tools.find((t) => t.tool.agentId === 'main-agent');
    const movedEdge = moved.edges.find((e) => e.fromNodeId === 'main-agent');
    if (!movedActor || !movedTool || !movedEdge) {
      throw new Error('Cena movida incompleta para teste de overrides');
    }

    expect(movedActor.x).toBe(mainActor.x + 160);
    expect(movedActor.y).toBe(mainActor.y + 80);
    expect(movedTool.x).toBe(mainTool.x + 160);
    expect(movedTool.y).toBe(mainTool.y + 80);
    expect(movedEdge.d).not.toBe(baseEdge.d);
    expect(movedEdge.sourceAnchor).not.toEqual(baseEdge.sourceAnchor);
  });

  it('alinha coordenadas com snapToGrid', () => {
    expect(GRAPH_GRID_SNAP).toBe(24);
    expect(snapToGrid(0)).toBe(0);
    expect(snapToGrid(11)).toBe(0);
    expect(snapToGrid(13)).toBe(GRAPH_GRID_SNAP);
    expect(snapToGrid(35)).toBe(24);
    expect(snapToGrid(22, 10)).toBe(20);
  });

  it('calcula snap magnetico e guias de alinhamento estilo Obsidian', () => {
    const others = [{ x: 300, y: 200, width: 228, height: 84 }];

    // Borda esquerda a 4px de distancia -> encaixa em x=300 e emite guia vertical.
    const leftSnap = computeAlignmentSnap(
      { x: 304, y: 60, width: 228, height: 84 },
      others,
      6,
    );
    expect(leftSnap.x).toBe(300);
    expect(leftSnap.y).toBe(60);
    expect(leftSnap.guides).toHaveLength(1);
    expect(leftSnap.guides[0]).toMatchObject({ axis: 'x', position: 300 });

    // Fora do limiar -> nao altera nem cria guias.
    const miss = computeAlignmentSnap(
      { x: 320, y: 60, width: 228, height: 84 },
      others,
      6,
    );
    expect(miss.x).toBe(320);
    expect(miss.y).toBe(60);
    expect(miss.guides).toEqual([]);
  });

  it('resolve colisoes em tempo real empurrando vizinhos sem deslocar o card arrastado', () => {
    const base = computePositionedGraph(SAMPLE_GRAPH, 'hierarchy');
    const main = base.actors.find((a) => a.actor.id === 'main-agent');
    const sub = base.actors.find((a) => a.actor.id === 'sub-1');
    if (!main || !sub) {
      throw new Error('Fixture SAMPLE_GRAPH sem main-agent ou sub-1');
    }

    // Arrasta main-agent diretamente sobre a coordenada de sub-1.
    const desired = { x: sub.x, y: sub.y };
    const result = resolveDragCollisionOverrides(
      base,
      {},
      actorPositionKey('main-agent'),
      desired,
    );
    expect(result.collidedKeys).toContain(actorPositionKey('sub-1'));

    const resolved = applyPositionOverrides(base, result.overrides);
    const movedMain = resolved.actors.find((a) => a.actor.id === 'main-agent');
    const pushedSub = resolved.actors.find((a) => a.actor.id === 'sub-1');
    if (!movedMain || !pushedSub) {
      throw new Error('Atores ausentes apos colisao');
    }

    // O card arrastado permanece exatamente na posicao do ponteiro.
    expect(movedMain.x).toBe(desired.x);
    expect(movedMain.y).toBe(desired.y);

    // O vizinho foi empurrado mantendo afastamento minimo (sem sobreposicao).
    const overlapX =
      Math.min(movedMain.x + movedMain.width, pushedSub.x + pushedSub.width) -
      Math.max(movedMain.x, pushedSub.x);
    const overlapY =
      Math.min(movedMain.y + movedMain.height, pushedSub.y + pushedSub.height) -
      Math.max(movedMain.y, pushedSub.y);
    expect(overlapX < 0 || overlapY < 0).toBe(true);

    // Perto da borda (x: 10, y: 10), nao teleporta para PADDING.
    const nearEdge = resolveDragCollisionOverrides(
      base,
      {},
      actorPositionKey('main-agent'),
      { x: 10, y: 10 },
    );
    expect(nearEdge.overrides[actorPositionKey('main-agent')]).toEqual({
      x: 10,
      y: 10,
    });

    // Arrastar ferramenta contra ator que possui pilula filha a direita:
    // a pilula filha acompanha o pai com delta exato, sem duplo deslocamento nem override proprio.
    const baseTool = SAMPLE_GRAPH.tools[0];
    if (!baseTool) {
      throw new Error('Fixture SAMPLE_GRAPH sem tool base');
    }
    const toolGraph: SessionGraphModel = {
      ...SAMPLE_GRAPH,
      tools: [
        baseTool,
        {
          ...baseTool,
          id: 'tool:sub-1:search_files',
          agentId: 'sub-1',
          toolName: 'search_files',
        },
      ],
    };
    const toolBase = computePositionedGraph(toolGraph, 'hierarchy');
    const subActor = toolBase.actors.find((a) => a.actor.id === 'sub-1');
    const childTool = toolBase.tools.find(
      (t) => t.tool.id === 'tool:sub-1:search_files',
    );
    const intruderTool = toolBase.tools.find((t) => t.tool.id === baseTool.id);
    if (!subActor || !childTool || !intruderTool) {
      throw new Error('Fixture de colisao ferramenta->ator incompleta');
    }
    const pushResult = resolveDragCollisionOverrides(
      toolBase,
      {},
      toolPositionKey(baseTool.id),
      { x: subActor.x + 12, y: subActor.y + 20 },
    );
    expect(
      pushResult.overrides[toolPositionKey('tool:sub-1:search_files')],
    ).toBeUndefined();
    const afterPush = applyPositionOverrides(toolBase, pushResult.overrides);
    const pushedSubActor = afterPush.actors.find((a) => a.actor.id === 'sub-1');
    const movedChildTool = afterPush.tools.find(
      (t) => t.tool.id === 'tool:sub-1:search_files',
    );
    if (!pushedSubActor || !movedChildTool) {
      throw new Error('Atores/ferramentas ausentes apos empurrao por tool');
    }
    expect(movedChildTool.x - childTool.x).toBeCloseTo(
      pushedSubActor.x - subActor.x,
      1,
    );
    expect(movedChildTool.y - childTool.y).toBeCloseTo(
      pushedSubActor.y - subActor.y,
      1,
    );
  });

  it('posiciona ferramentas orfas sem empilhar, tolera ciclos de delegacao e preserva tool com override proprio', () => {
    const actorA = SAMPLE_GRAPH.actors[1];
    const actorB = SAMPLE_GRAPH.actors[2];
    if (!actorA || !actorB) {
      throw new Error('Fixture SAMPLE_GRAPH incompleta');
    }
    const cycleGraph: SessionGraphModel = {
      ...SAMPLE_GRAPH,
      actors: [
        {
          ...actorA,
          id: 'a',
          parentAgentId: 'b',
          kind: 'subagent',
        },
        {
          ...actorB,
          id: 'b',
          parentAgentId: 'a',
          kind: 'subagent',
        },
      ],
      tools: [
        {
          id: 'orphan-1',
          agentId: 'missing-agent',
          toolName: 't1',
          invocationCount: 1,
          runningCount: 0,
          succeededCount: 1,
          failedCount: 0,
          latestStatus: 'succeeded',
          lastInvokedAt: '2026-12-18T10:00:05.000Z',
          fidelity: 'native',
          invocations: [],
        },
        {
          id: 'orphan-2',
          agentId: 'missing-agent',
          toolName: 't2',
          invocationCount: 1,
          runningCount: 0,
          succeededCount: 1,
          failedCount: 0,
          latestStatus: 'succeeded',
          lastInvokedAt: '2026-12-18T10:00:06.000Z',
          fidelity: 'native',
          invocations: [],
        },
      ],
      edges: [],
      messages: [],
    };

    const scene = computePositionedGraph(cycleGraph, 'hierarchy');
    expect(scene.tools).toHaveLength(2);
    const [o1, o2] = scene.tools;
    if (!o1 || !o2) {
      throw new Error('Ferramentas orfas nao posicionadas');
    }
    expect(Math.hypot(o1.x - o2.x, o1.y - o2.y)).toBeGreaterThan(100);

    // Em radial, override preserva dimensoes minimas e mantem ferramenta com override proprio fixa.
    const baseRadial = computePositionedGraph(SAMPLE_GRAPH, 'radial');
    const mainActor = baseRadial.actors.find(
      (a) => a.actor.id === 'main-agent',
    );
    const mainTool = baseRadial.tools.find(
      (t) => t.tool.agentId === 'main-agent',
    );
    if (!mainActor || !mainTool) {
      throw new Error('Cena radial incompleta');
    }
    const pinnedToolPos = { x: 48, y: 48 };
    const overriddenRadial = applyPositionOverrides(baseRadial, {
      [actorPositionKey('main-agent')]: {
        x: mainActor.x + 80,
        y: mainActor.y + 40,
      },
      [toolPositionKey(mainTool.tool.id)]: pinnedToolPos,
    });
    const movedTool = overriddenRadial.tools.find(
      (t) => t.tool.id === mainTool.tool.id,
    );
    expect(movedTool?.x).toBe(pinnedToolPos.x);
    expect(movedTool?.y).toBe(pinnedToolPos.y);
    expect(overriddenRadial.width).toBeGreaterThanOrEqual(760);
    expect(overriddenRadial.height).toBeGreaterThanOrEqual(520);
  });

  it('sanitiza posicoes persistidas rejeitando chaves reservadas, coordenadas absurdas e excesso de escopos', () => {
    const raw: Record<string, unknown> = {
      __proto__: { 'actor:x': { x: 1, y: 2 } },
      constructor: { 'actor:x': { x: 1, y: 2 } },
      badScope: {
        prototype: { x: 10, y: 20 },
        'actor:huge': { x: 1e9, y: 0 },
        'actor:nan': { x: Number.NaN, y: 10 },
        'actor:ok': { x: 64, y: 96 },
      },
    };
    for (let i = 0; i < MAX_STORED_SCOPES + 10; i += 1) {
      raw[`s-${i}:hierarchy`] = { 'actor:a': { x: i * 16, y: 32 } };
    }

    const sanitized = sanitizeStoredPositions(raw);
    expect(Object.keys(sanitized)).toHaveLength(MAX_STORED_SCOPES);
    expect(hasOwnScope(sanitized, '__proto__')).toBe(false);
    expect(hasOwnScope(sanitized, 'constructor')).toBe(false);
    expect(hasOwnScope(sanitized, 'toString')).toBe(false);
    expect(hasOwnScope(sanitized, `s-${MAX_STORED_SCOPES + 9}:hierarchy`)).toBe(
      true,
    );
    expect(hasOwnScope(sanitized, 'badScope')).toBe(false);

    const smallSanitized = sanitizeStoredPositions({
      validScope: {
        prototype: { x: 10, y: 20 },
        'actor:huge': { x: 1e9, y: 0 },
        'actor:ok': { x: 64, y: 96 },
      },
    });
    expect(smallSanitized.validScope).toEqual({
      'actor:ok': { x: 64, y: 96 },
    });
  });

  it('omite ferramentas do canvas com includeTools=false e quebra camada hierarquica grande em multiplas linhas balanceadas', () => {
    const manySubagents = Array.from({ length: 12 }, (_, i) => ({
      id: `sub-${i + 1}`,
      kind: 'subagent' as const,
      label: `Agente ${i + 1}`,
      parentAgentId: 'main-agent',
      status: 'completed' as const,
      fidelity: 'native' as const,
      isActive: false,
      observedLate: false,
      firstSeenAt: `2026-12-18T10:00:${String(i + 1).padStart(2, '0')}.000Z`,
      lastSeenAt: '2026-12-18T10:01:00.000Z',
      messageSentCount: 1,
      messageReceivedCount: 1,
      toolInvocationCount: 2,
      failedToolCount: 0,
      touchedFileCount: 0,
    }));

    const largeGraph: SessionGraphModel = {
      ...SAMPLE_GRAPH,
      actors: [...SAMPLE_GRAPH.actors.slice(0, 2), ...manySubagents],
      edges: manySubagents.map((sub, i) => ({
        id: `edge:main->${sub.id}`,
        fromNodeId: 'main-agent',
        toNodeId: sub.id,
        hasOppositePair: false,
        isReturnFlow: false,
        hasDelegation: true,
        messageCount: 1,
        latestAt: `2026-12-18T10:00:${String(i + 1).padStart(2, '0')}.000Z`,
        isActive: false,
        fidelity: 'native' as const,
        messageIds: [`m-${i}`],
      })),
    };

    const hierarchy = computePositionedGraph(largeGraph, 'hierarchy', {
      includeTools: false,
    });
    expect(hierarchy.tools).toEqual([]);
    expect(hierarchy.tethers).toEqual([]);
    expect(hierarchy.actors).toHaveLength(14);

    // 12 subagentes em 3 sub-linhas de 4 -> largura compacta (< 1600px, em vez de > 4000px em linha reta).
    expect(hierarchy.width).toBeLessThan(1600);
    const subBoxes = hierarchy.actors.filter(
      (b) => b.actor.kind === 'subagent',
    );
    const distinctSubYs = new Set(subBoxes.map((b) => Math.round(b.y)));
    expect(distinctSubYs.size).toBe(3);

    // Garante zero sobreposição entre todos os atores tanto no hierárquico quanto no radial em 2 anéis.
    const radial = computePositionedGraph(largeGraph, 'radial', {
      includeTools: false,
    });
    expect(radial.tools).toEqual([]);
    expect(radial.tethers).toEqual([]);

    for (const scene of [hierarchy, radial]) {
      for (let i = 0; i < scene.actors.length; i += 1) {
        const a = scene.actors[i];
        if (!a) continue;
        for (let j = i + 1; j < scene.actors.length; j += 1) {
          const b = scene.actors[j];
          if (!b) continue;
          const overlapX =
            Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const overlapY =
            Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          expect(overlapX > 0 && overlapY > 0).toBe(false);
        }
      }
    }
  });

  it('mantem sem sobreposicao camada >16 atores (5 colunas), profundidade >=3 e radial de 2 aneis com ferramentas', () => {
    const twentySubagents = Array.from({ length: 20 }, (_, i) => ({
      id: `sub-${i + 1}`,
      kind: 'subagent' as const,
      label: `Worker ${i + 1}`,
      parentAgentId: 'main-agent',
      status: 'completed' as const,
      fidelity: 'native' as const,
      isActive: false,
      observedLate: false,
      firstSeenAt: `2026-12-18T10:00:${String(i + 1).padStart(2, '0')}.000Z`,
      lastSeenAt: '2026-12-18T10:01:00.000Z',
      messageSentCount: 1,
      messageReceivedCount: 1,
      toolInvocationCount: 1,
      failedToolCount: 0,
      touchedFileCount: 0,
    }));

    // Profundidade 3: netos de pais em sub-linhas diferentes (sub-1 na linha 1, sub-6 na linha 2).
    const templateSub = twentySubagents[0];
    if (!templateSub) {
      throw new Error('Fixture de 20 subagentes vazia');
    }
    const grandChildren = [
      {
        ...templateSub,
        id: 'grand-1',
        label: 'Neto A1',
        parentAgentId: 'sub-1',
      },
      {
        ...templateSub,
        id: 'grand-2',
        label: 'Neto B1',
        parentAgentId: 'sub-6',
      },
      {
        ...templateSub,
        id: 'grand-3',
        label: 'Neto A2',
        parentAgentId: 'sub-1',
      },
      {
        ...templateSub,
        id: 'grand-4',
        label: 'Neto B2',
        parentAgentId: 'sub-6',
      },
    ];

    const ringTools = twentySubagents.slice(0, 8).map((sub) => ({
      id: `tool:${sub.id}:read_file`,
      agentId: sub.id,
      toolName: 'read_file',
      invocationCount: 1,
      runningCount: 0,
      succeededCount: 1,
      failedCount: 0,
      latestStatus: 'succeeded' as const,
      lastInvokedAt: '2026-12-18T10:00:30.000Z',
      fidelity: 'native' as const,
      invocations: [],
    }));

    const megaGraph: SessionGraphModel = {
      ...SAMPLE_GRAPH,
      actors: [
        ...SAMPLE_GRAPH.actors.slice(0, 2),
        ...twentySubagents,
        ...grandChildren,
      ],
      tools: [...SAMPLE_GRAPH.tools, ...ringTools],
      edges: [],
    };

    const hierarchyNoTools = computePositionedGraph(megaGraph, 'hierarchy', {
      includeTools: false,
    });
    const subBoxes = hierarchyNoTools.actors.filter((b) =>
      b.actor.id.startsWith('sub-'),
    );
    // 20 subagentes -> 4 sub-linhas de 5 colunas.
    expect(new Set(subBoxes.map((b) => Math.round(b.y))).size).toBe(4);
    for (const box of hierarchyNoTools.actors) {
      expect(box.x).toBeGreaterThanOrEqual(64);
    }

    // Verifica que netos do mesmo pai (grand-1 e grand-3) ficam contíguos no eixo X.
    const xOf = (id: string) =>
      hierarchyNoTools.actors.find((b) => b.actor.id === id)?.x ?? 0;
    expect(Math.max(xOf('grand-1'), xOf('grand-3'))).toBeLessThan(
      Math.min(xOf('grand-2'), xOf('grand-4')),
    );

    // Radial de 2 anéis com ferramentas ativas no anel 1 -> zero sobreposição.
    const radialWithTools = computePositionedGraph(megaGraph, 'radial', {
      includeTools: true,
    });
    const allBoxes = [...radialWithTools.actors, ...radialWithTools.tools];
    for (let i = 0; i < allBoxes.length; i += 1) {
      const a = allBoxes[i];
      if (!a) continue;
      for (let j = i + 1; j < allBoxes.length; j += 1) {
        const b = allBoxes[j];
        if (!b) continue;
        const overlapX =
          Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY =
          Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(overlapX > 0 && overlapY > 0).toBe(false);
      }
    }
  });
});

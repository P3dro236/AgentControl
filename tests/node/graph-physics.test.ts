import { describe, expect, it } from 'vitest';
import type { SessionGraphModel } from '../../src/core/domain/session-graph';
import {
  actorPositionKey,
  applyPositionOverrides,
  computePositionedGraph,
  toolPositionKey,
} from '../../src/modules/graph/graph-layouts';
import {
  GRAPH_PHYSICS_CONFIG,
  GraphPhysicsEngine,
} from '../../src/modules/graph/graph-physics';

function createBaseGraph(): SessionGraphModel {
  return {
    projectId: 'proj-physics',
    session: {
      id: 'sess-physics',
      projectId: 'proj-physics',
      harness: 'antigravity',
      status: 'running',
      observedLate: false,
      firstEventAt: '2026-12-19T10:00:00.000Z',
      lastEventAt: '2026-12-19T10:05:00.000Z',
      eventCount: 10,
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:05:00.000Z',
    },
    state: 'active',
    incompleteDataReasons: [],
    isTruncated: false,
    actors: [
      {
        id: 'hub',
        kind: 'agent',
        label: 'Hub',
        status: 'running',
        fidelity: 'native',
        isActive: true,
        observedLate: false,
        firstSeenAt: '2026-12-19T10:00:00.000Z',
        lastSeenAt: '2026-12-19T10:05:00.000Z',
        messageSentCount: 5,
        messageReceivedCount: 2,
        toolInvocationCount: 2,
        failedToolCount: 0,
        touchedFileCount: 0,
      },
      {
        id: 'leaf-1',
        kind: 'subagent',
        label: 'Leaf 1',
        parentAgentId: 'hub',
        status: 'completed',
        fidelity: 'native',
        isActive: false,
        observedLate: false,
        firstSeenAt: '2026-12-19T10:01:00.000Z',
        lastSeenAt: '2026-12-19T10:04:00.000Z',
        messageSentCount: 1,
        messageReceivedCount: 1,
        toolInvocationCount: 0,
        failedToolCount: 0,
        touchedFileCount: 0,
      },
      {
        id: 'leaf-2',
        kind: 'subagent',
        label: 'Leaf 2',
        parentAgentId: 'hub',
        status: 'completed',
        fidelity: 'native',
        isActive: false,
        observedLate: false,
        firstSeenAt: '2026-12-19T10:01:00.000Z',
        lastSeenAt: '2026-12-19T10:04:00.000Z',
        messageSentCount: 1,
        messageReceivedCount: 1,
        toolInvocationCount: 0,
        failedToolCount: 0,
        touchedFileCount: 0,
      },
      {
        id: 'leaf-3',
        kind: 'subagent',
        label: 'Leaf 3',
        parentAgentId: 'hub',
        status: 'completed',
        fidelity: 'native',
        isActive: false,
        observedLate: false,
        firstSeenAt: '2026-12-19T10:01:00.000Z',
        lastSeenAt: '2026-12-19T10:04:00.000Z',
        messageSentCount: 1,
        messageReceivedCount: 1,
        toolInvocationCount: 0,
        failedToolCount: 0,
        touchedFileCount: 0,
      },
      {
        id: 'leaf-4',
        kind: 'subagent',
        label: 'Leaf 4',
        parentAgentId: 'hub',
        status: 'completed',
        fidelity: 'native',
        isActive: false,
        observedLate: false,
        firstSeenAt: '2026-12-19T10:01:00.000Z',
        lastSeenAt: '2026-12-19T10:04:00.000Z',
        messageSentCount: 1,
        messageReceivedCount: 1,
        toolInvocationCount: 0,
        failedToolCount: 0,
        touchedFileCount: 0,
      },
    ],
    tools: [
      {
        id: 'tool-hub-1',
        agentId: 'hub',
        toolName: 'run_tests',
        invocationCount: 2,
        runningCount: 0,
        succeededCount: 2,
        failedCount: 0,
        latestStatus: 'succeeded',
        lastInvokedAt: '2026-12-19T10:03:00.000Z',
        fidelity: 'native',
        invocations: [],
      },
    ],
    edges: [
      {
        id: 'e1',
        fromNodeId: 'hub',
        toNodeId: 'leaf-1',
        hasOppositePair: false,
        isReturnFlow: false,
        hasDelegation: true,
        messageCount: 1,
        latestAt: '2026-12-19T10:01:00.000Z',
        isActive: false,
        fidelity: 'native',
        messageIds: ['m1'],
      },
      {
        id: 'e2',
        fromNodeId: 'hub',
        toNodeId: 'leaf-2',
        hasOppositePair: false,
        isReturnFlow: false,
        hasDelegation: true,
        messageCount: 1,
        latestAt: '2026-12-19T10:01:00.000Z',
        isActive: false,
        fidelity: 'native',
        messageIds: ['m2'],
      },
      {
        id: 'e3',
        fromNodeId: 'hub',
        toNodeId: 'leaf-3',
        hasOppositePair: false,
        isReturnFlow: false,
        hasDelegation: true,
        messageCount: 1,
        latestAt: '2026-12-19T10:01:00.000Z',
        isActive: false,
        fidelity: 'native',
        messageIds: ['m3'],
      },
      {
        id: 'e4',
        fromNodeId: 'hub',
        toNodeId: 'leaf-4',
        hasOppositePair: false,
        isReturnFlow: false,
        hasDelegation: true,
        messageCount: 1,
        latestAt: '2026-12-19T10:01:00.000Z',
        isActive: false,
        fidelity: 'native',
        messageIds: ['m4'],
      },
    ],
    messages: [],
    fileChanges: [],
    timeline: [],
  };
}

function boxesOverlap(
  a: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  b: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

describe('GraphPhysicsEngine', () => {
  it('nasce em sleeping = true sem movimento espontaneo na carga inicial', () => {
    const graph = createBaseGraph();
    const baseScene = computePositionedGraph(graph, 'hierarchy');
    const engine = new GraphPhysicsEngine();
    engine.syncScene(baseScene, {}, graph.edges);

    expect(engine.isSleeping).toBe(true);
    const frame = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
    expect(frame.sleeping).toBe(true);
    expect(frame.changed).toBe(false);
    expect(frame.renderOverrides).toEqual({});
    expect(frame.committedOverrides).toEqual({});
    expect(frame.collidedKeys).toEqual([]);
  });

  it('mantem integracao deterministica entre 60Hz, 144Hz e limita spike de 500ms a MAX_SUB_STEPS', () => {
    const graph = createBaseGraph();
    const baseScene = computePositionedGraph(graph, 'hierarchy');
    const hubBox = baseScene.actors.find((a) => a.actor.id === 'hub');
    if (!hubBox) {
      throw new Error('Actor hub ausente');
    }
    const hubKey = actorPositionKey('hub');

    const runFlickAt = (stepMs: number, minTicks: number) => {
      const engine = new GraphPhysicsEngine();
      engine.syncScene(baseScene, {}, graph.edges);
      engine.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
      engine.moveDrag(hubKey, hubBox.x + 120, hubBox.y, 16);
      engine.endDrag(hubKey, 16, { allowInertia: true });
      const targetMs = minTicks * GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS;
      let elapsed = 0;
      let latest = engine.stepFrame(0);
      while (elapsed < targetMs - 0.0001) {
        latest = engine.stepFrame(stepMs);
        elapsed += stepMs;
      }
      return latest;
    };

    // Ambos completam exatamente 6 passos fixos de 16.667ms (6 frames @ 60Hz vs 15 frames @ 144Hz).
    const res60 = runFlickAt(1000 / 60, 6);
    const res144 = runFlickAt(1000 / 144, 6);
    const pos60 = res60.renderOverrides[hubKey];
    const pos144 = res144.renderOverrides[hubKey];
    expect(pos60).toBeDefined();
    expect(pos144).toBeDefined();
    expect(Math.abs((pos60?.x ?? 0) - (pos144?.x ?? 0))).toBeLessThanOrEqual(
      0.1,
    );

    // Spike de 500ms deve avançar no máximo MAX_SUB_STEPS (2 ticks).
    const engineSpike = new GraphPhysicsEngine();
    engineSpike.syncScene(baseScene, {}, graph.edges);
    engineSpike.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
    engineSpike.moveDrag(hubKey, hubBox.x + 120, hubBox.y, 16);
    engineSpike.endDrag(hubKey, 16, { allowInertia: true });
    const spikeRes = engineSpike.stepFrame(500);

    const engineTwo = new GraphPhysicsEngine();
    engineTwo.syncScene(baseScene, {}, graph.edges);
    engineTwo.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
    engineTwo.moveDrag(hubKey, hubBox.x + 120, hubBox.y, 16);
    engineTwo.endDrag(hubKey, 16, { allowInertia: true });
    engineTwo.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
    const twoRes = engineTwo.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);

    expect(spikeRes.renderOverrides[hubKey]).toEqual(
      twoRes.renderOverrides[hubKey],
    );
  });

  it('move pilula filha com mola criticamente amortecida sem overshoot e respeitando limite de tether', () => {
    const graph = createBaseGraph();
    const baseScene = computePositionedGraph(graph, 'hierarchy');
    const hubBox = baseScene.actors.find((a) => a.actor.id === 'hub');
    const toolBox = baseScene.tools.find((t) => t.tool.id === 'tool-hub-1');
    if (!hubBox || !toolBox) {
      throw new Error('Fixture incompleta');
    }

    const hubKey = actorPositionKey('hub');
    const toolKey = toolPositionKey('tool-hub-1');
    const relX = toolBox.x - hubBox.x;
    const targetToolX = hubBox.x + 240 + relX;

    const engine = new GraphPhysicsEngine();
    engine.syncScene(baseScene, {}, graph.edges);
    engine.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
    engine.moveDrag(hubKey, hubBox.x + 240, hubBox.y, 16);
    engine.endDrag(hubKey, 16, { allowInertia: false });

    // No primeiro tick após salto grande, distância de lag deve ser limitada a MAX_TOOL_TETHER_LAG_PX.
    const firstFrame = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
    const firstTool = firstFrame.renderOverrides[toolKey];
    expect(firstTool).toBeDefined();
    const lagAfterJump = Math.abs(targetToolX - (firstTool?.x ?? 0));
    expect(lagAfterJump).toBeLessThanOrEqual(
      GRAPH_PHYSICS_CONFIG.MAX_TOOL_TETHER_LAG_PX + 0.1,
    );

    let prevX = firstTool?.x ?? toolBox.x;
    let slept = firstFrame.sleeping;
    for (let i = 0; i < 80 && !slept; i += 1) {
      const frame = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
      const rendered = applyPositionOverrides(baseScene, frame.renderOverrides);
      const tPos = rendered.tools.find((t) => t.tool.id === 'tool-hub-1');
      const currentX = tPos?.x ?? prevX;
      // Zero overshoot e monotonicidade em direção ao offset final.
      expect(currentX).toBeGreaterThanOrEqual(prevX - 0.1);
      expect(currentX).toBeLessThanOrEqual(targetToolX + 0.1);
      prevX = currentX;
      slept = frame.sleeping;
    }

    expect(slept).toBe(true);
    expect(Math.abs(prevX - targetToolX)).toBeLessThanOrEqual(0.1);
  });

  it('aplica vies topologico b limitado a <= 8px e retorna suavemente sem poluir committedOverrides', () => {
    const graph = createBaseGraph();
    const baseScene = computePositionedGraph(graph, 'hierarchy');
    const hubBox = baseScene.actors.find((a) => a.actor.id === 'hub');
    const leafBox = baseScene.actors.find((a) => a.actor.id === 'leaf-1');
    if (!hubBox || !leafBox) {
      throw new Error('Fixture incompleta');
    }

    // Arrastar hub (deg=5) puxa leaf-1 (deg=1) mais fortemente do que leaf-1 puxa hub.
    const measureTug = (
      draggedId: string,
      neighborId: string,
      dragDelta: number,
    ) => {
      const draggedBox = baseScene.actors.find((a) => a.actor.id === draggedId);
      const neighborBox = baseScene.actors.find(
        (a) => a.actor.id === neighborId,
      );
      if (!draggedBox || !neighborBox) {
        throw new Error('Actor ausente');
      }
      const engine = new GraphPhysicsEngine();
      engine.syncScene(baseScene, {}, graph.edges);
      const dKey = actorPositionKey(draggedId);
      const nKey = actorPositionKey(neighborId);
      engine.beginDrag(dKey, draggedBox.x, draggedBox.y, 0);
      // Move para cima/esquerda evitando colisão direta entre hub e leaf-1.
      engine.moveDrag(
        dKey,
        draggedBox.x + dragDelta,
        draggedBox.y + dragDelta,
        16,
      );

      let maxDisp = 0;
      let latest = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
      for (let i = 0; i < 40; i += 1) {
        latest = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
        const pos = latest.renderOverrides[nKey];
        if (pos) {
          const disp = Math.hypot(pos.x - neighborBox.x, pos.y - neighborBox.y);
          if (disp > maxDisp) {
            maxDisp = disp;
          }
        }
      }

      // Não deve sujar committedOverrides com o vizinho apenas puxado elasticamente.
      expect(latest.committedOverrides[nKey]).toBeUndefined();
      expect(maxDisp).toBeLessThanOrEqual(
        GRAPH_PHYSICS_CONFIG.MAX_NEIGHBOR_TUG_PX + 0.1,
      );

      // Soltar retorna o vizinho à âncora exata.
      engine.endDrag(dKey, 1000, { allowInertia: false });
      let finalFrame = latest;
      for (let i = 0; i < 80; i += 1) {
        finalFrame = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
        if (finalFrame.sleeping) {
          break;
        }
      }
      expect(finalFrame.sleeping).toBe(true);
      expect(finalFrame.committedOverrides[nKey]).toBeUndefined();
      expect(finalFrame.renderOverrides[nKey]).toBeUndefined();
      return maxDisp;
    };

    // Regime linear/moderado: verifica viés topológico b = deg(dragged)/(deg(dragged)+deg(neighbor)).
    const leafTuggedByHub = measureTug('hub', 'leaf-1', -20);
    const hubTuggedByLeaf = measureTug('leaf-1', 'hub', -20);
    expect(leafTuggedByHub).toBeGreaterThan(hubTuggedByLeaf);

    // Regime saturado: verifica teto <= 8px mesmo em arraste muito longo.
    const saturatedTug = measureTug('hub', 'leaf-1', -400);
    expect(saturatedTug).toBeLessThanOrEqual(
      GRAPH_PHYSICS_CONFIG.MAX_NEIGHBOR_TUG_PX + 0.1,
    );
  });

  it('suporta flick com inercia, preserva intervalo de 85ms, corta apos pausa de 150ms (> 110ms), colide sem sobreposicao e entra em sleep', () => {
    const graph = createBaseGraph();
    const baseScene = computePositionedGraph(graph, 'hierarchy');
    const hubBox = baseScene.actors.find((a) => a.actor.id === 'hub');
    const leafBox = baseScene.actors.find((a) => a.actor.id === 'leaf-1');
    if (!hubBox || !leafBox) {
      throw new Error('Fixture incompleta');
    }
    const hubKey = actorPositionKey('hub');
    const leafKey = actorPositionKey('leaf-1');

    // 1. Intervalo de 85ms (<= STALE_THROW_MS = 110ms) preserva velocidade e gera glide > 0px.
    const briefPauseEngine = new GraphPhysicsEngine();
    briefPauseEngine.syncScene(baseScene, {}, graph.edges);
    briefPauseEngine.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
    const briefMove = briefPauseEngine.moveDrag(
      hubKey,
      hubBox.x + 120,
      hubBox.y,
      16,
    );
    briefPauseEngine.endDrag(hubKey, 16 + 85, { allowInertia: true });
    const briefAfter = briefPauseEngine.stepFrame(
      GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS,
    );
    expect(briefAfter.committedOverrides[hubKey]?.x ?? 0).toBeGreaterThan(
      briefMove.committedOverrides[hubKey]?.x ?? 0,
    );

    // 2. Pausa de 150ms (> STALE_THROW_MS = 110ms) corta completamente a inércia (0px de glide).
    const staleEngine = new GraphPhysicsEngine();
    staleEngine.syncScene(baseScene, {}, graph.edges);
    staleEngine.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
    const staleMove = staleEngine.moveDrag(
      hubKey,
      hubBox.x + 120,
      hubBox.y,
      16,
    );
    staleEngine.endDrag(hubKey, 16 + 150, { allowInertia: true });
    const staleAfter = staleEngine.stepFrame(
      GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS,
    );
    expect(staleAfter.committedOverrides[hubKey]).toEqual(
      staleMove.committedOverrides[hubKey],
    );

    // 3. Flick rápido na direção de leaf-1 deve deslizar, colidir sem sobreposição final e entrar em sleep.
    const engine = new GraphPhysicsEngine();
    engine.syncScene(baseScene, {}, graph.edges);
    engine.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
    // Posiciona hub logo acima da linha de leaf-1 (gap vertical ~30px) e lança para baixo com alta velocidade.
    const approachX = leafBox.x;
    const approachY = leafBox.y - hubBox.height - 80;
    const releaseX = leafBox.x;
    const releaseY = leafBox.y - hubBox.height - 32;
    engine.moveDrag(hubKey, approachX, approachY, 16);
    engine.moveDrag(hubKey, releaseX, releaseY, 24);
    engine.endDrag(hubKey, 30, { allowInertia: true });

    let slept = false;
    let sawCollision = false;
    let lastFrame = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
    for (let i = 0; i < 120; i += 1) {
      if (lastFrame.collidedKeys.includes(leafKey)) {
        sawCollision = true;
      }
      if (lastFrame.sleeping) {
        slept = true;
        break;
      }
      lastFrame = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
    }

    expect(slept).toBe(true);
    expect(
      sawCollision || lastFrame.committedOverrides[leafKey] !== undefined,
    ).toBe(true);
    const finalScene = applyPositionOverrides(
      baseScene,
      lastFrame.committedOverrides,
    );
    const finalHub = finalScene.actors.find((a) => a.actor.id === 'hub');
    const finalLeaf = finalScene.actors.find((a) => a.actor.id === 'leaf-1');
    expect(finalHub).toBeDefined();
    expect(finalLeaf).toBeDefined();
    if (finalHub && finalLeaf) {
      expect(boxesOverlap(finalHub, finalLeaf)).toBe(false);
    }
  });

  it('nao gera inercia fantasma no primeiro moveDrag com sampleVelocity: false', () => {
    const graph = createBaseGraph();
    const baseScene = computePositionedGraph(graph, 'hierarchy');
    const hubBox = baseScene.actors.find((a) => a.actor.id === 'hub');
    if (!hubBox) {
      throw new Error('Actor hub ausente');
    }
    const hubKey = actorPositionKey('hub');
    const engine = new GraphPhysicsEngine();
    engine.syncScene(baseScene, {}, graph.edges);
    engine.beginDrag(hubKey, hubBox.x, hubBox.y, 100);
    // Mesmo com deslocamento alto em dt=0ms, sampleVelocity: false não amostra EMA.
    const moved = engine.moveDrag(hubKey, hubBox.x + 80, hubBox.y, 100, {
      sampleVelocity: false,
    });
    engine.endDrag(hubKey, 100, { allowInertia: true });
    const after = engine.stepFrame(GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS);
    expect(after.committedOverrides[hubKey]).toEqual(
      moved.committedOverrides[hubKey],
    );
  });

  it('ignora deltaMs nao finito/negativo em stepFrame e normaliza coordenadas nao finitas em clampCoord', () => {
    const graph = createBaseGraph();
    const baseScene = computePositionedGraph(graph, 'hierarchy');
    const hubBox = baseScene.actors.find((a) => a.actor.id === 'hub');
    if (!hubBox) {
      throw new Error('Actor hub ausente');
    }
    const hubKey = actorPositionKey('hub');
    const engine = new GraphPhysicsEngine();
    engine.syncScene(baseScene, {}, graph.edges);
    engine.beginDrag(hubKey, hubBox.x, hubBox.y, 0);
    const nanMove = engine.moveDrag(
      hubKey,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      16,
    );
    expect(nanMove.committedOverrides[hubKey]).toEqual({ x: 0, y: 0 });

    engine.endDrag(hubKey, 16, { allowInertia: false });
    const negFrame = engine.stepFrame(-5);
    expect(negFrame.changed).toBe(false);
    const nanFrame = engine.stepFrame(Number.NaN);
    expect(nanFrame.changed).toBe(false);
    const infFrame = engine.stepFrame(Number.POSITIVE_INFINITY);
    expect(infFrame.changed).toBe(false);
  });
});

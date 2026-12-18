import type {
  GraphActorNode,
  GraphDirectionalEdge,
  GraphLayoutId,
  GraphMessageItem,
  GraphToolNode,
  SessionGraphModel,
} from '../../shared/ipc/contracts';

export interface PositionedActorBox {
  readonly actor: GraphActorNode;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PositionedToolBox {
  readonly tool: GraphToolNode;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PositionedEdgePath {
  readonly id: string;
  readonly d: string;
  readonly labelX: number;
  readonly labelY: number;
  readonly label: string;
  readonly isReturnFlow: boolean;
  readonly hasDelegation: boolean;
  readonly isActive: boolean;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly edge?: GraphDirectionalEdge;
  readonly message?: GraphMessageItem;
}

export interface PositionedTether {
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly isRunning: boolean;
  readonly hasFailure: boolean;
}

export interface SwimlaneLifeline {
  readonly actorId: string;
  readonly x: number;
  readonly y1: number;
  readonly y2: number;
}

export interface PositionedGraphScene {
  readonly layout: GraphLayoutId;
  readonly width: number;
  readonly height: number;
  readonly actors: readonly PositionedActorBox[];
  readonly tools: readonly PositionedToolBox[];
  readonly edges: readonly PositionedEdgePath[];
  readonly tethers: readonly PositionedTether[];
  readonly lifelines: readonly SwimlaneLifeline[];
}

const ACTOR_W = 204;
const ACTOR_H = 74;
const TOOL_W = 148;
const TOOL_H = 30;
const PADDING = 48;
const BIDIRECTIONAL_OFFSET = 22;

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function buildCurvedEdge(
  from: PositionedActorBox,
  to: PositionedActorBox,
  offset: number,
): { readonly d: string; readonly labelX: number; readonly labelY: number } {
  const fx = from.x + from.width / 2;
  const fy = from.y + from.height / 2;
  const tx = to.x + to.width / 2;
  const ty = to.y + to.height / 2;
  const dx = tx - fx;
  const dy = ty - fy;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;

  // Ponto de saída/entrada aproximado na borda da caixa do ator.
  const startPad = Math.min(from.width, from.height) * 0.56;
  const endPad = Math.min(to.width, to.height) * 0.58;
  const sx = fx + ux * startPad;
  const sy = fy + uy * startPad;
  const ex = tx - ux * endPad;
  const ey = ty - uy * endPad;

  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  // Vetor perpendicular unitário.
  const px = -uy;
  const py = ux;
  const cx = mx + px * offset;
  const cy = my + py * offset;

  const d =
    offset === 0
      ? `M ${round(sx)} ${round(sy)} L ${round(ex)} ${round(ey)}`
      : `M ${round(sx)} ${round(sy)} Q ${round(cx)} ${round(cy)} ${round(ex)} ${round(ey)}`;

  // Ponto médio da curva quadrática em t = 0.5.
  const lx = offset === 0 ? mx : 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const ly = offset === 0 ? my : 0.25 * sy + 0.5 * cy + 0.25 * ey;
  return { d, labelX: round(lx), labelY: round(ly) };
}

function edgeLabel(edge: GraphDirectionalEdge): string {
  const tag = edge.hasDelegation
    ? 'delegação'
    : edge.isReturnFlow
      ? 'retorno'
      : 'msg';
  return `${tag} · ${edge.messageCount}`;
}

function computeHierarchyLayout(
  graph: SessionGraphModel,
): PositionedGraphScene {
  const depths = new Map<string, number>();
  const actorById = new Map(graph.actors.map((a) => [a.id, a]));

  const computeDepth = (id: string, visiting: Set<string>): number => {
    const cached = depths.get(id);
    if (cached !== undefined) {
      return cached;
    }
    const actor = actorById.get(id);
    if (!actor || actor.kind === 'user') {
      depths.set(id, 0);
      return 0;
    }
    if (actor.kind === 'agent' || !actor.parentAgentId) {
      const hasUser = graph.actors.some((a) => a.kind === 'user');
      const d = hasUser ? 1 : 0;
      depths.set(id, d);
      return d;
    }
    if (visiting.has(id) || !actorById.has(actor.parentAgentId)) {
      depths.set(id, 2);
      return 2;
    }
    visiting.add(id);
    const parentDepth = computeDepth(actor.parentAgentId, visiting);
    const d = parentDepth + 1;
    depths.set(id, d);
    return d;
  };

  for (const actor of graph.actors) {
    computeDepth(actor.id, new Set());
  }

  const layers = new Map<number, GraphActorNode[]>();
  for (const actor of graph.actors) {
    const d = depths.get(actor.id) ?? 0;
    const list = layers.get(d) ?? [];
    list.push(actor);
    layers.set(d, list);
  }

  const toolsByAgent = new Map<string, GraphToolNode[]>();
  for (const tool of graph.tools) {
    const list = toolsByAgent.get(tool.agentId) ?? [];
    list.push(tool);
    toolsByAgent.set(tool.agentId, list);
  }

  const colGap = 110;
  const rowGap = 112;
  const toolGapY = 8;
  const toolOffsetX = 24;

  const sortedDepths = [...layers.keys()].sort((a, b) => a - b);
  const slotWidthFor = (actor: GraphActorNode) =>
    (toolsByAgent.get(actor.id)?.length ?? 0) > 0
      ? ACTOR_W + toolOffsetX + TOOL_W
      : ACTOR_W;

  let maxLayerWidth = 640;
  for (const d of sortedDepths) {
    const row = layers.get(d) ?? [];
    const total =
      row.reduce((acc, a) => acc + slotWidthFor(a), 0) +
      Math.max(0, row.length - 1) * colGap;
    if (total > maxLayerWidth) {
      maxLayerWidth = total;
    }
  }

  const width = maxLayerWidth + PADDING * 2;
  const actorBoxes: PositionedActorBox[] = [];
  const actorBoxMap = new Map<string, PositionedActorBox>();
  const toolBoxes: PositionedToolBox[] = [];
  const tethers: PositionedTether[] = [];

  let currentY = PADDING;
  for (const d of sortedDepths) {
    const row = layers.get(d) ?? [];
    const rowWidth =
      row.reduce((acc, a) => acc + slotWidthFor(a), 0) +
      Math.max(0, row.length - 1) * colGap;
    let currentX = (width - rowWidth) / 2;
    let maxRowHeight = ACTOR_H;

    for (const actor of row) {
      const box: PositionedActorBox = {
        actor,
        x: round(currentX),
        y: round(currentY),
        width: ACTOR_W,
        height: ACTOR_H,
      };
      actorBoxes.push(box);
      actorBoxMap.set(actor.id, box);

      const agentTools = toolsByAgent.get(actor.id) ?? [];
      if (agentTools.length > 0) {
        const tx = currentX + ACTOR_W + toolOffsetX;
        let ty = currentY;
        for (const tool of agentTools) {
          toolBoxes.push({
            tool,
            x: round(tx),
            y: round(ty),
            width: TOOL_W,
            height: TOOL_H,
          });
          tethers.push({
            id: `tether:${tool.id}`,
            x1: round(currentX + ACTOR_W),
            y1: round(currentY + ACTOR_H / 2),
            x2: round(tx),
            y2: round(ty + TOOL_H / 2),
            isRunning: tool.runningCount > 0,
            hasFailure: tool.failedCount > 0,
          });
          ty += TOOL_H + toolGapY;
        }
        const toolsHeight =
          agentTools.length * TOOL_H + (agentTools.length - 1) * toolGapY;
        if (toolsHeight > maxRowHeight) {
          maxRowHeight = toolsHeight;
        }
      }

      currentX += slotWidthFor(actor) + colGap;
    }
    currentY += maxRowHeight + rowGap;
  }

  const edges: PositionedEdgePath[] = [];
  for (const edge of graph.edges) {
    const from = actorBoxMap.get(edge.fromNodeId);
    const to = actorBoxMap.get(edge.toNodeId);
    if (!from || !to) {
      continue;
    }
    const offset = edge.hasOppositePair
      ? edge.isReturnFlow
        ? -BIDIRECTIONAL_OFFSET
        : BIDIRECTIONAL_OFFSET
      : 0;
    const geom = buildCurvedEdge(from, to, offset);
    edges.push({
      id: edge.id,
      d: geom.d,
      labelX: geom.labelX,
      labelY: geom.labelY,
      label: edgeLabel(edge),
      isReturnFlow: edge.isReturnFlow,
      hasDelegation: edge.hasDelegation,
      isActive: edge.isActive,
      fromNodeId: edge.fromNodeId,
      toNodeId: edge.toNodeId,
      edge,
    });
  }

  return {
    layout: 'hierarchy',
    width: round(Math.max(width, 680)),
    height: round(Math.max(currentY - rowGap + PADDING, 360)),
    actors: actorBoxes,
    tools: toolBoxes,
    edges,
    tethers,
    lifelines: [],
  };
}

function computeSwimlanesLayout(
  graph: SessionGraphModel,
): PositionedGraphScene {
  const laneGap = 56;
  const laneStep = ACTOR_W + laneGap;
  const width = Math.max(
    680,
    PADDING * 2 +
      graph.actors.length * ACTOR_W +
      Math.max(0, graph.actors.length - 1) * laneGap,
  );

  const actorBoxes: PositionedActorBox[] = [];
  const laneCenterX = new Map<string, number>();

  for (let i = 0; i < graph.actors.length; i += 1) {
    const actor = graph.actors[i];
    if (!actor) {
      continue;
    }
    const x = PADDING + i * laneStep;
    const y = PADDING;
    actorBoxes.push({
      actor,
      x: round(x),
      y: round(y),
      width: ACTOR_W,
      height: ACTOR_H,
    });
    laneCenterX.set(actor.id, x + ACTOR_W / 2);
  }

  const rowStartY = PADDING + ACTOR_H + 40;
  const rowStepY = 44;
  const edges: PositionedEdgePath[] = [];

  for (let i = 0; i < graph.messages.length; i += 1) {
    const msg = graph.messages[i];
    if (!msg) {
      continue;
    }
    const fx = laneCenterX.get(msg.fromNodeId);
    const tx = laneCenterX.get(msg.toNodeId);
    if (fx === undefined || tx === undefined || fx === tx) {
      continue;
    }
    const y = rowStartY + i * rowStepY;
    const isReturn = tx < fx;
    const label =
      msg.kind === 'delegation'
        ? msg.role
          ? `delegar: ${msg.role}`
          : 'delegação'
        : msg.direction === 'inbound'
          ? 'retorno'
          : 'mensagem';
    edges.push({
      id: `swim:${msg.id}`,
      d: `M ${round(fx)} ${round(y)} L ${round(tx)} ${round(y)}`,
      labelX: round((fx + tx) / 2),
      labelY: round(y - 8),
      label: `#${i + 1} ${label}`,
      isReturnFlow: isReturn,
      hasDelegation: msg.kind === 'delegation',
      isActive: graph.state === 'active' && i === graph.messages.length - 1,
      fromNodeId: msg.fromNodeId,
      toNodeId: msg.toNodeId,
      message: msg,
    });
  }

  const toolsStartY =
    rowStartY + Math.max(1, graph.messages.length) * rowStepY + 20;
  const toolsByAgent = new Map<string, GraphToolNode[]>();
  for (const tool of graph.tools) {
    const list = toolsByAgent.get(tool.agentId) ?? [];
    list.push(tool);
    toolsByAgent.set(tool.agentId, list);
  }

  const toolBoxes: PositionedToolBox[] = [];
  const tethers: PositionedTether[] = [];
  let maxBottomY = toolsStartY;

  for (const actor of graph.actors) {
    const cx = laneCenterX.get(actor.id);
    if (cx === undefined) {
      continue;
    }
    const agentTools = toolsByAgent.get(actor.id) ?? [];
    let ty = toolsStartY;
    for (const tool of agentTools) {
      const tx = cx - TOOL_W / 2;
      toolBoxes.push({
        tool,
        x: round(tx),
        y: round(ty),
        width: TOOL_W,
        height: TOOL_H,
      });
      tethers.push({
        id: `tether:${tool.id}`,
        x1: round(cx),
        y1: round(ty - 6),
        x2: round(cx),
        y2: round(ty),
        isRunning: tool.runningCount > 0,
        hasFailure: tool.failedCount > 0,
      });
      ty += TOOL_H + 8;
      if (ty > maxBottomY) {
        maxBottomY = ty;
      }
    }
  }

  const lifelineEndY = maxBottomY + 12;
  const lifelines: SwimlaneLifeline[] = actorBoxes.map((box) => ({
    actorId: box.actor.id,
    x: round(box.x + box.width / 2),
    y1: round(box.y + box.height),
    y2: round(lifelineEndY),
  }));

  return {
    layout: 'swimlanes',
    width: round(width),
    height: round(Math.max(lifelineEndY + PADDING, 380)),
    actors: actorBoxes,
    tools: toolBoxes,
    edges,
    tethers,
    lifelines,
  };
}

function computeRadialLayout(graph: SessionGraphModel): PositionedGraphScene {
  const centerActor =
    graph.actors.find((a) => a.kind === 'agent') ?? graph.actors[0];
  const outerActors = graph.actors.filter((a) => a.id !== centerActor?.id);

  const innerRadius = outerActors.length > 0 ? 220 : 0;
  const toolRadiusOffset = 155;
  const totalRadius =
    innerRadius + (graph.tools.length > 0 ? toolRadiusOffset : 60) + 120;
  const size = Math.max(720, totalRadius * 2);
  const cx = size / 2;
  const cy = size / 2;

  const actorBoxes: PositionedActorBox[] = [];
  const actorBoxMap = new Map<string, PositionedActorBox>();
  const actorAngles = new Map<string, number>();

  if (centerActor) {
    const box: PositionedActorBox = {
      actor: centerActor,
      x: round(cx - ACTOR_W / 2),
      y: round(cy - ACTOR_H / 2),
      width: ACTOR_W,
      height: ACTOR_H,
    };
    actorBoxes.push(box);
    actorBoxMap.set(centerActor.id, box);
    actorAngles.set(centerActor.id, Math.PI / 2);
  }

  for (let i = 0; i < outerActors.length; i += 1) {
    const actor = outerActors[i];
    if (!actor) {
      continue;
    }
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / outerActors.length;
    const ax = cx + Math.cos(angle) * innerRadius;
    const ay = cy + Math.sin(angle) * innerRadius;
    const box: PositionedActorBox = {
      actor,
      x: round(ax - ACTOR_W / 2),
      y: round(ay - ACTOR_H / 2),
      width: ACTOR_W,
      height: ACTOR_H,
    };
    actorBoxes.push(box);
    actorBoxMap.set(actor.id, box);
    actorAngles.set(actor.id, angle);
  }

  const toolsByAgent = new Map<string, GraphToolNode[]>();
  for (const tool of graph.tools) {
    const list = toolsByAgent.get(tool.agentId) ?? [];
    list.push(tool);
    toolsByAgent.set(tool.agentId, list);
  }

  const toolBoxes: PositionedToolBox[] = [];
  const tethers: PositionedTether[] = [];

  for (const [agentId, agentTools] of toolsByAgent.entries()) {
    const owner = actorBoxMap.get(agentId);
    if (!owner) {
      continue;
    }
    const ox = owner.x + owner.width / 2;
    const oy = owner.y + owner.height / 2;
    const baseAngle = actorAngles.get(agentId) ?? 0;
    const isCenter = agentId === centerActor?.id;
    const spread = isCenter
      ? Math.min(Math.PI * 1.4, agentTools.length * 0.36)
      : Math.min(Math.PI * 0.75, agentTools.length * 0.3);
    const radius = isCenter ? 190 : 145;

    for (let i = 0; i < agentTools.length; i += 1) {
      const tool = agentTools[i];
      if (!tool) {
        continue;
      }
      const angle =
        agentTools.length === 1
          ? baseAngle
          : baseAngle - spread / 2 + (i * spread) / (agentTools.length - 1);
      const tx = ox + Math.cos(angle) * radius;
      const ty = oy + Math.sin(angle) * radius;
      toolBoxes.push({
        tool,
        x: round(tx - TOOL_W / 2),
        y: round(ty - TOOL_H / 2),
        width: TOOL_W,
        height: TOOL_H,
      });
      tethers.push({
        id: `tether:${tool.id}`,
        x1: round(ox),
        y1: round(oy),
        x2: round(tx),
        y2: round(ty),
        isRunning: tool.runningCount > 0,
        hasFailure: tool.failedCount > 0,
      });
    }
  }

  const edges: PositionedEdgePath[] = [];
  for (const edge of graph.edges) {
    const from = actorBoxMap.get(edge.fromNodeId);
    const to = actorBoxMap.get(edge.toNodeId);
    if (!from || !to) {
      continue;
    }
    const offset = edge.hasOppositePair
      ? edge.isReturnFlow
        ? -BIDIRECTIONAL_OFFSET
        : BIDIRECTIONAL_OFFSET
      : 0;
    const geom = buildCurvedEdge(from, to, offset);
    edges.push({
      id: edge.id,
      d: geom.d,
      labelX: geom.labelX,
      labelY: geom.labelY,
      label: edgeLabel(edge),
      isReturnFlow: edge.isReturnFlow,
      hasDelegation: edge.hasDelegation,
      isActive: edge.isActive,
      fromNodeId: edge.fromNodeId,
      toNodeId: edge.toNodeId,
      edge,
    });
  }

  return {
    layout: 'radial',
    width: round(size),
    height: round(size),
    actors: actorBoxes,
    tools: toolBoxes,
    edges,
    tethers,
    lifelines: [],
  };
}

export function computePositionedGraph(
  graph: SessionGraphModel,
  layout: GraphLayoutId,
): PositionedGraphScene {
  if (graph.actors.length === 0) {
    return {
      layout,
      width: 680,
      height: 360,
      actors: [],
      tools: [],
      edges: [],
      tethers: [],
      lifelines: [],
    };
  }
  if (layout === 'swimlanes') {
    return computeSwimlanesLayout(graph);
  }
  if (layout === 'radial') {
    return computeRadialLayout(graph);
  }
  return computeHierarchyLayout(graph);
}

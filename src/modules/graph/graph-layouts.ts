import type {
  GraphActorNode,
  GraphDirectionalEdge,
  GraphLayoutId,
  GraphMessageItem,
  GraphToolNode,
  SessionGraphModel,
} from '../../shared/ipc/contracts';

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export type GraphPositionOverrides = Readonly<Record<string, Point2D>>;

export const GRAPH_GRID_SNAP = 16;

export function actorPositionKey(actorId: string): string {
  return `actor:${actorId}`;
}

export function toolPositionKey(toolId: string): string {
  return `tool:${toolId}`;
}

export function snapToGrid(value: number, step = GRAPH_GRID_SNAP): number {
  return Math.round(value / step) * step;
}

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
  readonly sourceAnchor: Point2D;
  readonly targetAnchor: Point2D;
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
  readonly agentId: string;
  readonly toolId: string;
  readonly d: string;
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

const ACTOR_W = 228;
const ACTOR_H = 84;
const TOOL_W = 156;
const TOOL_H = 30;
const PADDING = 64;
const MIN_BOX_GAP = 24;
const PAIR_PORT_SHIFT = 14;
const PAIR_CONTROL_BOW = 18;
const PORT_MARGIN = 14;
const HIERARCHY_TOOL_ROWS = 4;

interface RectBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface MutableOverlapBox {
  readonly id: string;
  x: number;
  y: number;
  readonly width: number;
  readonly height: number;
  readonly pinned?: boolean;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    return (min + max) / 2;
  }
  return Math.min(max, Math.max(min, value));
}

function buildObsidianEdge(
  from: RectBox,
  to: RectBox,
  hasOppositePair: boolean,
  isReturnFlow: boolean,
): {
  readonly d: string;
  readonly labelX: number;
  readonly labelY: number;
  readonly sourceAnchor: Point2D;
  readonly targetAnchor: Point2D;
} {
  const fx = from.x + from.width / 2;
  const fy = from.y + from.height / 2;
  const tx = to.x + to.width / 2;
  const ty = to.y + to.height / 2;
  const dx = tx - fx;
  const dy = ty - fy;
  const dist = Math.hypot(dx, dy) || 1;
  const horizontal = Math.abs(dx) >= Math.abs(dy);

  const pairShift = hasOppositePair
    ? isReturnFlow
      ? -PAIR_PORT_SHIFT
      : PAIR_PORT_SHIFT
    : 0;
  const bow = hasOppositePair
    ? isReturnFlow
      ? -PAIR_CONTROL_BOW
      : PAIR_CONTROL_BOW
    : 0;

  let sx: number;
  let sy: number;
  let ex: number;
  let ey: number;
  let cx1: number;
  let cy1: number;
  let cx2: number;
  let cy2: number;

  const tangent = Math.min(130, Math.max(44, dist * 0.36));

  if (horizontal) {
    const dir = dx >= 0 ? 1 : -1;
    sx = dx >= 0 ? from.x + from.width : from.x;
    ex = dx >= 0 ? to.x : to.x + to.width;
    sy = clamp(
      fy + pairShift,
      from.y + PORT_MARGIN,
      from.y + from.height - PORT_MARGIN,
    );
    ey = clamp(
      ty + pairShift,
      to.y + PORT_MARGIN,
      to.y + to.height - PORT_MARGIN,
    );
    cx1 = sx + dir * tangent;
    cy1 = sy + bow;
    cx2 = ex - dir * tangent;
    cy2 = ey + bow;
  } else {
    const dir = dy >= 0 ? 1 : -1;
    sy = dy >= 0 ? from.y + from.height : from.y;
    ey = dy >= 0 ? to.y : to.y + to.height;
    sx = clamp(
      fx + pairShift,
      from.x + PORT_MARGIN,
      from.x + from.width - PORT_MARGIN,
    );
    ex = clamp(
      tx + pairShift,
      to.x + PORT_MARGIN,
      to.x + to.width - PORT_MARGIN,
    );
    cx1 = sx + bow;
    cy1 = sy + dir * tangent;
    cx2 = ex + bow;
    cy2 = ey - dir * tangent;
  }

  const rsx = round(sx);
  const rsy = round(sy);
  const rcx1 = round(cx1);
  const rcy1 = round(cy1);
  const rcx2 = round(cx2);
  const rcy2 = round(cy2);
  const rex = round(ex);
  const rey = round(ey);

  const d = `M ${rsx} ${rsy} C ${rcx1} ${rcy1}, ${rcx2} ${rcy2}, ${rex} ${rey}`;
  // Ponto médio exato da curva de Bézier cúbica em t = 0.5.
  const labelX = round(0.125 * sx + 0.375 * cx1 + 0.375 * cx2 + 0.125 * ex);
  const labelY = round(0.125 * sy + 0.375 * cy1 + 0.375 * cy2 + 0.125 * ey);

  return {
    d,
    labelX,
    labelY,
    sourceAnchor: { x: rsx, y: rsy },
    targetAnchor: { x: rex, y: rey },
  };
}

function buildToolTether(
  owner: PositionedActorBox,
  toolBox: PositionedToolBox,
): PositionedTether {
  const ox = owner.x + owner.width / 2;
  const oy = owner.y + owner.height / 2;
  const tx = toolBox.x + toolBox.width / 2;
  const ty = toolBox.y + toolBox.height / 2;
  const dx = tx - ox;
  const dy = ty - oy;

  let x1: number;
  let y1: number;
  let x2: number;
  let y2: number;
  let cx1: number;
  let cy1: number;
  let cx2: number;
  let cy2: number;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const dir = dx >= 0 ? 1 : -1;
    x1 = dx >= 0 ? owner.x + owner.width : owner.x;
    y1 = clamp(ty, owner.y + 16, owner.y + owner.height - 16);
    x2 = dx >= 0 ? toolBox.x : toolBox.x + toolBox.width;
    y2 = ty;
    const handle = Math.max(18, Math.abs(x2 - x1) * 0.45);
    cx1 = x1 + dir * handle;
    cy1 = y1;
    cx2 = x2 - dir * handle;
    cy2 = y2;
  } else {
    const dir = dy >= 0 ? 1 : -1;
    x1 = clamp(tx, owner.x + 20, owner.x + owner.width - 20);
    y1 = dy >= 0 ? owner.y + owner.height : owner.y;
    x2 = tx;
    y2 = dy >= 0 ? toolBox.y : toolBox.y + toolBox.height;
    const handle = Math.max(16, Math.abs(y2 - y1) * 0.45);
    cx1 = x1;
    cy1 = y1 + dir * handle;
    cx2 = x2;
    cy2 = y2 - dir * handle;
  }

  const rx1 = round(x1);
  const ry1 = round(y1);
  const rx2 = round(x2);
  const ry2 = round(y2);
  return {
    id: `tether:${toolBox.tool.id}`,
    agentId: toolBox.tool.agentId,
    toolId: toolBox.tool.id,
    d: `M ${rx1} ${ry1} C ${round(cx1)} ${round(cy1)}, ${round(cx2)} ${round(cy2)}, ${rx2} ${ry2}`,
    x1: rx1,
    y1: ry1,
    x2: rx2,
    y2: ry2,
    isRunning: toolBox.tool.runningCount > 0,
    hasFailure: toolBox.tool.failedCount > 0,
  };
}

function edgeLabel(edge: GraphDirectionalEdge): string {
  const tag = edge.hasDelegation
    ? 'delegação'
    : edge.isReturnFlow
      ? 'retorno'
      : 'msg';
  return `${tag} · ${edge.messageCount}`;
}

function resolveBoxOverlaps(
  boxes: MutableOverlapBox[],
  gap = MIN_BOX_GAP,
): { readonly shiftX: number; readonly shiftY: number } {
  const maxPasses = 32;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let movedAny = false;
    for (let i = 0; i < boxes.length; i += 1) {
      const a = boxes[i];
      if (!a) {
        continue;
      }
      for (let j = i + 1; j < boxes.length; j += 1) {
        const b = boxes[j];
        if (!b || (a.pinned && b.pinned)) {
          continue;
        }
        const aLeft = a.x - gap / 2;
        const aRight = a.x + a.width + gap / 2;
        const aTop = a.y - gap / 2;
        const aBottom = a.y + a.height + gap / 2;
        const bLeft = b.x - gap / 2;
        const bRight = b.x + b.width + gap / 2;
        const bTop = b.y - gap / 2;
        const bBottom = b.y + b.height + gap / 2;

        const overlapX = Math.min(aRight, bRight) - Math.max(aLeft, bLeft);
        const overlapY = Math.min(aBottom, bBottom) - Math.max(aTop, bTop);
        if (overlapX <= 0 || overlapY <= 0) {
          continue;
        }

        movedAny = true;
        const aWeight = a.pinned ? 0 : b.pinned ? 1 : 0.5;
        const bWeight = b.pinned ? 0 : a.pinned ? 1 : 0.5;

        if (overlapX <= overlapY) {
          const acx = a.x + a.width / 2;
          const bcx = b.x + b.width / 2;
          const dir = acx <= bcx ? 1 : -1;
          a.x -= dir * overlapX * aWeight;
          b.x += dir * overlapX * bWeight;
        } else {
          const acy = a.y + a.height / 2;
          const bcy = b.y + b.height / 2;
          const dir = acy <= bcy ? 1 : -1;
          a.y -= dir * overlapY * aWeight;
          b.y += dir * overlapY * bWeight;
        }
      }
    }
    if (!movedAny) {
      break;
    }
  }

  if (boxes.length === 0) {
    return { shiftX: 0, shiftY: 0 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const box of boxes) {
    if (box.x < minX) {
      minX = box.x;
    }
    if (box.y < minY) {
      minY = box.y;
    }
  }

  const shiftX = minX < PADDING ? PADDING - minX : 0;
  const shiftY = minY < PADDING ? PADDING - minY : 0;
  if (shiftX !== 0 || shiftY !== 0) {
    for (const box of boxes) {
      box.x += shiftX;
      box.y += shiftY;
    }
  }

  return { shiftX, shiftY };
}

function minBoundsForLayout(layout: GraphLayoutId): {
  readonly width: number;
  readonly height: number;
} {
  if (layout === 'radial') {
    return { width: 760, height: 520 };
  }
  return { width: 720, height: 400 };
}

function finalizePlacedScene(
  layout: 'hierarchy' | 'radial',
  graph: SessionGraphModel,
  actorPlacement: Map<string, MutableOverlapBox>,
  toolPlacement: Map<string, MutableOverlapBox>,
): PositionedGraphScene {
  const orphans = graph.tools.filter((t) => !toolPlacement.has(t.id));
  if (orphans.length > 0) {
    const existing = [...actorPlacement.values(), ...toolPlacement.values()];
    const baseY =
      existing.reduce((max, b) => Math.max(max, b.y + b.height), PADDING) + 48;
    const cols = Math.min(4, orphans.length);
    for (let i = 0; i < orphans.length; i += 1) {
      const tool = orphans[i];
      if (!tool) {
        continue;
      }
      const col = i % cols;
      const row = Math.floor(i / cols);
      toolPlacement.set(tool.id, {
        id: toolPositionKey(tool.id),
        x: PADDING + col * (TOOL_W + 16),
        y: baseY + row * (TOOL_H + 10),
        width: TOOL_W,
        height: TOOL_H,
      });
    }
  }

  resolveBoxOverlaps([...actorPlacement.values(), ...toolPlacement.values()]);

  const actorBoxes: PositionedActorBox[] = graph.actors.map((actor) => {
    const b = actorPlacement.get(actor.id);
    return {
      actor,
      x: round(b?.x ?? PADDING),
      y: round(b?.y ?? PADDING),
      width: ACTOR_W,
      height: ACTOR_H,
    };
  });
  const actorBoxMap = new Map(actorBoxes.map((b) => [b.actor.id, b]));
  const toolBoxes: PositionedToolBox[] = graph.tools.map((tool) => {
    const b = toolPlacement.get(tool.id);
    return {
      tool,
      x: round(b?.x ?? PADDING),
      y: round(b?.y ?? PADDING),
      width: TOOL_W,
      height: TOOL_H,
    };
  });

  const minBounds = minBoundsForLayout(layout);
  const bounds = computeSceneBounds(
    actorBoxes,
    toolBoxes,
    minBounds.width,
    minBounds.height,
  );
  return {
    layout,
    width: bounds.width,
    height: bounds.height,
    actors: actorBoxes,
    tools: toolBoxes,
    edges: buildDirectionalEdges(graph.edges, actorBoxMap),
    tethers: buildAllTethers(toolBoxes, actorBoxMap),
    lifelines: [],
  };
}

function computeSceneBounds(
  actors: readonly PositionedActorBox[],
  tools: readonly PositionedToolBox[],
  minWidth = 720,
  minHeight = 400,
): { readonly width: number; readonly height: number } {
  let maxX = minWidth - PADDING;
  let maxY = minHeight - PADDING;
  for (const box of actors) {
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  for (const box of tools) {
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  return {
    width: round(Math.max(minWidth, maxX + PADDING)),
    height: round(Math.max(minHeight, maxY + PADDING)),
  };
}

function buildDirectionalEdges(
  graphEdges: readonly GraphDirectionalEdge[],
  actorBoxMap: ReadonlyMap<string, PositionedActorBox>,
): PositionedEdgePath[] {
  const edges: PositionedEdgePath[] = [];
  for (const edge of graphEdges) {
    const from = actorBoxMap.get(edge.fromNodeId);
    const to = actorBoxMap.get(edge.toNodeId);
    if (!from || !to) {
      continue;
    }
    const geom = buildObsidianEdge(
      from,
      to,
      edge.hasOppositePair,
      edge.isReturnFlow,
    );
    edges.push({
      id: edge.id,
      d: geom.d,
      labelX: geom.labelX,
      labelY: geom.labelY,
      label: edgeLabel(edge),
      sourceAnchor: geom.sourceAnchor,
      targetAnchor: geom.targetAnchor,
      isReturnFlow: edge.isReturnFlow,
      hasDelegation: edge.hasDelegation,
      isActive: edge.isActive,
      fromNodeId: edge.fromNodeId,
      toNodeId: edge.toNodeId,
      edge,
    });
  }
  return edges;
}

function buildAllTethers(
  tools: readonly PositionedToolBox[],
  actorBoxMap: ReadonlyMap<string, PositionedActorBox>,
): PositionedTether[] {
  const tethers: PositionedTether[] = [];
  for (const toolBox of tools) {
    const owner = actorBoxMap.get(toolBox.tool.agentId);
    if (!owner) {
      continue;
    }
    tethers.push(buildToolTether(owner, toolBox));
  }
  return tethers;
}

function groupToolsByAgent(
  tools: readonly GraphToolNode[],
): Map<string, GraphToolNode[]> {
  const map = new Map<string, GraphToolNode[]>();
  for (const tool of tools) {
    const list = map.get(tool.agentId) ?? [];
    list.push(tool);
    map.set(tool.agentId, list);
  }
  return map;
}

function computeHierarchyLayout(
  graph: SessionGraphModel,
): PositionedGraphScene {
  const depths = new Map<string, number>();
  const actorById = new Map(graph.actors.map((a) => [a.id, a]));
  const hasUser = graph.actors.some((a) => a.kind === 'user');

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
      const d = hasUser ? 1 : 0;
      depths.set(id, d);
      return d;
    }
    if (visiting.has(id) || !actorById.has(actor.parentAgentId)) {
      const fallbackDepth = hasUser ? 2 : 1;
      depths.set(id, fallbackDepth);
      return fallbackDepth;
    }
    visiting.add(id);
    const parentDepth = computeDepth(actor.parentAgentId, visiting);
    visiting.delete(id);
    const cachedAfter = depths.get(id);
    if (cachedAfter !== undefined) {
      return cachedAfter;
    }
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

  const toolsByAgent = groupToolsByAgent(graph.tools);
  const colGap = 132;
  const rowGap = 128;
  const toolOffsetX = 28;
  const toolGapX = 12;
  const toolGapY = 8;

  const toolColsFor = (count: number) =>
    count > 0 ? Math.ceil(count / HIERARCHY_TOOL_ROWS) : 0;
  const toolRowsFor = (count: number) => Math.min(count, HIERARCHY_TOOL_ROWS);
  const slotWidthFor = (actor: GraphActorNode) => {
    const cols = toolColsFor(toolsByAgent.get(actor.id)?.length ?? 0);
    if (cols === 0) {
      return ACTOR_W;
    }
    return ACTOR_W + toolOffsetX + cols * TOOL_W + (cols - 1) * toolGapX;
  };

  const sortedDepths = [...layers.keys()].sort((a, b) => a - b);
  let maxLayerWidth = 720;
  for (const d of sortedDepths) {
    const row = layers.get(d) ?? [];
    const total =
      row.reduce((acc, a) => acc + slotWidthFor(a), 0) +
      Math.max(0, row.length - 1) * colGap;
    if (total > maxLayerWidth) {
      maxLayerWidth = total;
    }
  }

  const provisionalWidth = maxLayerWidth + PADDING * 2;
  const actorPlacement = new Map<string, MutableOverlapBox>();
  const toolPlacement = new Map<string, MutableOverlapBox>();
  const actorCenterX = new Map<string, number>();

  let currentY = PADDING;
  for (const d of sortedDepths) {
    const rawRow = layers.get(d) ?? [];
    // Ordenação baricêntrica simples pela posição X do pai para reduzir cruzamentos.
    const row = [...rawRow].sort((a, b) => {
      const pax = a.parentAgentId
        ? (actorCenterX.get(a.parentAgentId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      const pbx = b.parentAgentId
        ? (actorCenterX.get(b.parentAgentId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      return pax - pbx;
    });

    const rowWidth =
      row.reduce((acc, a) => acc + slotWidthFor(a), 0) +
      Math.max(0, row.length - 1) * colGap;
    let currentX = (provisionalWidth - rowWidth) / 2;
    let maxRowHeight = ACTOR_H;

    for (const actor of row) {
      actorPlacement.set(actor.id, {
        id: actorPositionKey(actor.id),
        x: currentX,
        y: currentY,
        width: ACTOR_W,
        height: ACTOR_H,
      });
      actorCenterX.set(actor.id, currentX + ACTOR_W / 2);

      const agentTools = toolsByAgent.get(actor.id) ?? [];
      if (agentTools.length > 0) {
        for (let i = 0; i < agentTools.length; i += 1) {
          const tool = agentTools[i];
          if (!tool) {
            continue;
          }
          const colIdx = Math.floor(i / HIERARCHY_TOOL_ROWS);
          const rowIdx = i % HIERARCHY_TOOL_ROWS;
          toolPlacement.set(tool.id, {
            id: toolPositionKey(tool.id),
            x: currentX + ACTOR_W + toolOffsetX + colIdx * (TOOL_W + toolGapX),
            y: currentY + rowIdx * (TOOL_H + toolGapY),
            width: TOOL_W,
            height: TOOL_H,
          });
        }
        const rows = toolRowsFor(agentTools.length);
        const toolsHeight = rows * TOOL_H + (rows - 1) * toolGapY;
        if (toolsHeight > maxRowHeight) {
          maxRowHeight = toolsHeight;
        }
      }

      currentX += slotWidthFor(actor) + colGap;
    }

    currentY += maxRowHeight + rowGap;
  }

  return finalizePlacedScene('hierarchy', graph, actorPlacement, toolPlacement);
}

function computeSwimlanesLayout(
  graph: SessionGraphModel,
): PositionedGraphScene {
  const laneGap = 88;
  const laneStep = ACTOR_W + laneGap;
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

  const actorBoxMap = new Map(actorBoxes.map((b) => [b.actor.id, b]));
  const rowStartY = PADDING + ACTOR_H + 44;
  const rowStepY = 52;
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
      labelY: round(y - 10),
      label: `#${i + 1} ${label}`,
      sourceAnchor: { x: round(fx), y: round(y) },
      targetAnchor: { x: round(tx), y: round(y) },
      isReturnFlow: isReturn,
      hasDelegation: msg.kind === 'delegation',
      isActive: graph.state === 'active' && i === graph.messages.length - 1,
      fromNodeId: msg.fromNodeId,
      toNodeId: msg.toNodeId,
      message: msg,
    });
  }

  const toolsStartY =
    rowStartY + Math.max(1, graph.messages.length) * rowStepY + 28;
  const toolsByAgent = groupToolsByAgent(graph.tools);
  const toolBoxes: PositionedToolBox[] = [];
  let maxBottomY = toolsStartY;

  for (const actor of graph.actors) {
    const cx = laneCenterX.get(actor.id);
    if (cx === undefined) {
      continue;
    }
    const agentTools = toolsByAgent.get(actor.id) ?? [];
    let ty = toolsStartY;
    for (const tool of agentTools) {
      toolBoxes.push({
        tool,
        x: round(cx - TOOL_W / 2),
        y: round(ty),
        width: TOOL_W,
        height: TOOL_H,
      });
      ty += TOOL_H + 10;
      if (ty > maxBottomY) {
        maxBottomY = ty;
      }
    }
  }

  const lifelineEndY = maxBottomY + 16;
  const lifelines: SwimlaneLifeline[] = actorBoxes.map((box) => ({
    actorId: box.actor.id,
    x: round(box.x + box.width / 2),
    y1: round(box.y + box.height),
    y2: round(lifelineEndY),
  }));

  const bounds = computeSceneBounds(
    actorBoxes,
    toolBoxes,
    720,
    lifelineEndY + PADDING,
  );
  return {
    layout: 'swimlanes',
    width: bounds.width,
    height: bounds.height,
    actors: actorBoxes,
    tools: toolBoxes,
    edges,
    tethers: buildAllTethers(toolBoxes, actorBoxMap),
    lifelines,
  };
}

function computeRadialLayout(graph: SessionGraphModel): PositionedGraphScene {
  const centerActor =
    graph.actors.find((a) => a.kind === 'agent') ?? graph.actors[0];
  const outerActors = graph.actors.filter((a) => a.id !== centerActor?.id);
  const toolsByAgent = groupToolsByAgent(graph.tools);

  const actorPlacement = new Map<string, MutableOverlapBox>();
  const toolPlacement = new Map<string, MutableOverlapBox>();

  let centerRadius = Math.hypot(ACTOR_W / 2, ACTOR_H / 2);

  if (centerActor) {
    actorPlacement.set(centerActor.id, {
      id: actorPositionKey(centerActor.id),
      x: -ACTOR_W / 2,
      y: -ACTOR_H / 2,
      width: ACTOR_W,
      height: ACTOR_H,
      pinned: true,
    });

    // Acopla ferramentas do coordenador em grade compacta abaixo do card central.
    const centerTools = toolsByAgent.get(centerActor.id) ?? [];
    if (centerTools.length > 0) {
      const cols = centerTools.length === 1 ? 1 : 2;
      const gapX = 20;
      const gapY = 10;
      const gridW = cols * TOOL_W + (cols - 1) * gapX;
      const startX = -gridW / 2;
      const startY = ACTOR_H / 2 + 28;
      for (let i = 0; i < centerTools.length; i += 1) {
        const tool = centerTools[i];
        if (!tool) {
          continue;
        }
        const col = i % cols;
        const row = Math.floor(i / cols);
        const tx = startX + col * (TOOL_W + gapX);
        const ty = startY + row * (TOOL_H + gapY);
        toolPlacement.set(tool.id, {
          id: toolPositionKey(tool.id),
          x: tx,
          y: ty,
          width: TOOL_W,
          height: TOOL_H,
        });
        centerRadius = Math.max(
          centerRadius,
          Math.hypot(tx, ty),
          Math.hypot(tx + TOOL_W, ty + TOOL_H),
          Math.hypot(tx, ty + TOOL_H),
          Math.hypot(tx + TOOL_W, ty),
        );
      }
    }
  }

  const circumferenceRadius =
    outerActors.length > 0
      ? Math.ceil((outerActors.length * (ACTOR_W + 76)) / (2 * Math.PI))
      : 0;
  const innerRadius = Math.max(centerRadius + 150, circumferenceRadius, 260);
  const outerToolDist = Math.max(170, ACTOR_W / 2 + TOOL_W / 2 + 48);

  for (let i = 0; i < outerActors.length; i += 1) {
    const actor = outerActors[i];
    if (!actor) {
      continue;
    }
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / outerActors.length;
    const ax = Math.cos(angle) * innerRadius;
    const ay = Math.sin(angle) * innerRadius;
    actorPlacement.set(actor.id, {
      id: actorPositionKey(actor.id),
      x: ax - ACTOR_W / 2,
      y: ay - ACTOR_H / 2,
      width: ACTOR_W,
      height: ACTOR_H,
    });

    const agentTools = toolsByAgent.get(actor.id) ?? [];
    if (agentTools.length > 0) {
      const spread = Math.min(
        Math.PI * 0.72,
        Math.max(0.32, agentTools.length * 0.28),
      );
      for (let t = 0; t < agentTools.length; t += 1) {
        const tool = agentTools[t];
        if (!tool) {
          continue;
        }
        const tAngle =
          agentTools.length === 1
            ? angle
            : angle - spread / 2 + (t * spread) / (agentTools.length - 1);
        const tx = ax + Math.cos(tAngle) * outerToolDist;
        const ty = ay + Math.sin(tAngle) * outerToolDist;
        toolPlacement.set(tool.id, {
          id: toolPositionKey(tool.id),
          x: tx - TOOL_W / 2,
          y: ty - TOOL_H / 2,
          width: TOOL_W,
          height: TOOL_H,
        });
      }
    }
  }

  return finalizePlacedScene('radial', graph, actorPlacement, toolPlacement);
}

export function computePositionedGraph(
  graph: SessionGraphModel,
  layout: GraphLayoutId,
): PositionedGraphScene {
  if (graph.actors.length === 0) {
    return {
      layout,
      width: 720,
      height: 400,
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

export function applyPositionOverrides(
  scene: PositionedGraphScene,
  overrides: GraphPositionOverrides,
): PositionedGraphScene {
  if (Object.keys(overrides).length === 0) {
    return scene;
  }

  const actorDeltas = new Map<string, Point2D>();
  const actors: PositionedActorBox[] = scene.actors.map((box) => {
    const override = overrides[actorPositionKey(box.actor.id)];
    if (!override) {
      return box;
    }
    const nextX = round(override.x);
    const nextY = scene.layout === 'swimlanes' ? box.y : round(override.y);
    actorDeltas.set(box.actor.id, { x: nextX - box.x, y: nextY - box.y });
    return { ...box, x: nextX, y: nextY };
  });

  const tools: PositionedToolBox[] = scene.tools.map((box) => {
    const override = overrides[toolPositionKey(box.tool.id)];
    if (override) {
      return { ...box, x: round(override.x), y: round(override.y) };
    }
    const delta = actorDeltas.get(box.tool.agentId);
    if (!delta) {
      return box;
    }
    return {
      ...box,
      x: round(box.x + delta.x),
      y: round(box.y + delta.y),
    };
  });

  const actorBoxMap = new Map(actors.map((b) => [b.actor.id, b]));
  const tethers = buildAllTethers(tools, actorBoxMap);

  let edges: PositionedEdgePath[];
  let lifelines: SwimlaneLifeline[] = [];
  let minHeight = 400;

  if (scene.layout === 'swimlanes') {
    const laneCenterX = new Map(
      actors.map((b) => [b.actor.id, b.x + b.width / 2]),
    );
    edges = scene.edges.map((edge) => {
      const fx = laneCenterX.get(edge.fromNodeId);
      const tx = laneCenterX.get(edge.toNodeId);
      if (fx === undefined || tx === undefined) {
        return edge;
      }
      const y = edge.sourceAnchor.y;
      return {
        ...edge,
        d: `M ${round(fx)} ${round(y)} L ${round(tx)} ${round(y)}`,
        labelX: round((fx + tx) / 2),
        sourceAnchor: { x: round(fx), y: round(y) },
        targetAnchor: { x: round(tx), y: round(y) },
        isReturnFlow: tx < fx,
      };
    });
    const maxToolBottom = tools.reduce(
      (max, t) => Math.max(max, t.y + t.height + 16),
      0,
    );
    const prevLifelineEnd = scene.lifelines[0]?.y2 ?? 0;
    const lifelineEndY = Math.max(prevLifelineEnd, maxToolBottom);
    lifelines = actors.map((box) => ({
      actorId: box.actor.id,
      x: round(box.x + box.width / 2),
      y1: round(box.y + box.height),
      y2: round(lifelineEndY),
    }));
    minHeight = Math.max(400, lifelineEndY + PADDING);
  } else {
    edges = scene.edges.map((edge) => {
      const from = actorBoxMap.get(edge.fromNodeId);
      const to = actorBoxMap.get(edge.toNodeId);
      if (!from || !to) {
        return edge;
      }
      const geom = buildObsidianEdge(
        from,
        to,
        Boolean(edge.edge?.hasOppositePair),
        edge.isReturnFlow,
      );
      return {
        ...edge,
        d: geom.d,
        labelX: geom.labelX,
        labelY: geom.labelY,
        sourceAnchor: geom.sourceAnchor,
        targetAnchor: geom.targetAnchor,
      };
    });
  }

  const layoutMin = minBoundsForLayout(scene.layout);
  const bounds = computeSceneBounds(
    actors,
    tools,
    layoutMin.width,
    Math.max(layoutMin.height, minHeight),
  );
  return {
    ...scene,
    width: bounds.width,
    height: bounds.height,
    actors,
    tools,
    edges,
    tethers,
    lifelines,
  };
}

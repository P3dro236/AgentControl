import type {
  GraphActorNode,
  GraphDirectionalEdge,
  GraphLayoutId,
  GraphToolNode,
  SessionGraphModel,
} from '../../shared/ipc/contracts';

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export type GraphPositionOverrides = Readonly<Record<string, Point2D>>;

export const GRAPH_GRID_SNAP = 24;

const MAX_DRAG_COORD = 48_000;
const GUIDE_OVERHANG = 12;

export interface AlignmentGuide {
  readonly axis: 'x' | 'y';
  readonly position: number;
  readonly start: number;
  readonly end: number;
}

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface AlignmentSnapResult {
  readonly x: number;
  readonly y: number;
  readonly guides: readonly AlignmentGuide[];
}

export interface DragCollisionResult {
  readonly overrides: GraphPositionOverrides;
  readonly collidedKeys: readonly string[];
}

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

export interface PositionedGraphScene {
  readonly layout: GraphLayoutId;
  readonly width: number;
  readonly height: number;
  readonly actors: readonly PositionedActorBox[];
  readonly tools: readonly PositionedToolBox[];
  readonly edges: readonly PositionedEdgePath[];
  readonly tethers: readonly PositionedTether[];
}

export interface PositionedGraphOptions {
  readonly includeTools?: boolean;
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
const HIERARCHY_MAX_COLS = 4;
const HIERARCHY_LARGE_LAYER_THRESHOLD = 16;
const HIERARCHY_LARGE_MAX_COLS = 5;
const RADIAL_INNER_RING_LIMIT = 10;
const RADIAL_INNER_RING_MAX_ACTORS = 8;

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
  clampToPadding = true,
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

  if (!clampToPadding || boxes.length === 0) {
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

const MIN_CANVAS_WIDTH = 720;
const MIN_CANVAS_HEIGHT = 400;

function minBoundsForLayout(layout: GraphLayoutId): {
  readonly width: number;
  readonly height: number;
} {
  if (layout === 'radial') {
    return { width: 760, height: 520 };
  }
  return { width: MIN_CANVAS_WIDTH, height: MIN_CANVAS_HEIGHT };
}

function finalizePlacedScene(
  layout: GraphLayoutId,
  graph: SessionGraphModel,
  actorPlacement: Map<string, MutableOverlapBox>,
  toolPlacement: Map<string, MutableOverlapBox>,
  includeTools = true,
): PositionedGraphScene {
  const visibleTools = includeTools ? graph.tools : [];
  const orphans = visibleTools.filter((t) => !toolPlacement.has(t.id));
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

  resolveBoxOverlaps(
    includeTools
      ? [...actorPlacement.values(), ...toolPlacement.values()]
      : [...actorPlacement.values()],
  );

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
  const toolBoxes: PositionedToolBox[] = visibleTools.map((tool) => {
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
    tethers: includeTools ? buildAllTethers(toolBoxes, actorBoxMap) : [],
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

function splitLayerIntoSubRows(
  row: readonly GraphActorNode[],
): GraphActorNode[][] {
  if (row.length <= HIERARCHY_MAX_COLS) {
    return [[...row]];
  }
  const maxCols =
    row.length > HIERARCHY_LARGE_LAYER_THRESHOLD
      ? HIERARCHY_LARGE_MAX_COLS
      : HIERARCHY_MAX_COLS;
  const subRowCount = Math.ceil(row.length / maxCols);
  const baseSize = Math.floor(row.length / subRowCount);
  const remainder = row.length % subRowCount;
  const subRows: GraphActorNode[][] = [];
  let cursor = 0;
  for (let r = 0; r < subRowCount; r += 1) {
    const size = baseSize + (r < remainder ? 1 : 0);
    subRows.push(row.slice(cursor, cursor + size));
    cursor += size;
  }
  return subRows;
}

function computeHierarchyLayout(
  graph: SessionGraphModel,
  includeTools = true,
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

  const toolsByAgent = includeTools
    ? groupToolsByAgent(graph.tools)
    : new Map<string, GraphToolNode[]>();
  const colGap = includeTools ? 132 : 76;
  const layerGap = includeTools ? 128 : 112;
  const subRowGap = includeTools ? 64 : 52;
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
  const subRowWidth = (subRow: readonly GraphActorNode[]) =>
    subRow.reduce((acc, a) => acc + slotWidthFor(a), 0) +
    Math.max(0, subRow.length - 1) * colGap;

  const actorPlacement = new Map<string, MutableOverlapBox>();
  const toolPlacement = new Map<string, MutableOverlapBox>();
  const actorCenterX = new Map<string, number>();
  const actorCenterY = new Map<string, number>();

  // Posiciona cada sub-linha centrada em torno de x = 0 após o sort baricêntrico,
  // depois desloca todas as caixas para manter margem PADDING à esquerda.
  let currentY = PADDING;
  let minLeft = 0;
  for (const d of sortedDepths) {
    const rawRow = layers.get(d) ?? [];
    // Ordenação baricêntrica por (parentX, parentY, parentAgentId) mantém irmãos contíguos.
    const sortedRow = [...rawRow].sort((a, b) => {
      const pax = a.parentAgentId
        ? (actorCenterX.get(a.parentAgentId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      const pbx = b.parentAgentId
        ? (actorCenterX.get(b.parentAgentId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      if (pax !== pbx) {
        return pax - pbx;
      }
      const pay = a.parentAgentId
        ? (actorCenterY.get(a.parentAgentId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      const pby = b.parentAgentId
        ? (actorCenterY.get(b.parentAgentId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      if (pay !== pby) {
        return pay - pby;
      }
      return (a.parentAgentId ?? '').localeCompare(b.parentAgentId ?? '');
    });

    const subRows = splitLayerIntoSubRows(sortedRow);

    for (let subIdx = 0; subIdx < subRows.length; subIdx += 1) {
      const subRow = subRows[subIdx];
      if (!subRow || subRow.length === 0) {
        continue;
      }
      const rowWidth = subRowWidth(subRow);
      let currentX = -rowWidth / 2;
      if (currentX < minLeft) {
        minLeft = currentX;
      }
      let maxRowHeight = ACTOR_H;

      for (const actor of subRow) {
        actorPlacement.set(actor.id, {
          id: actorPositionKey(actor.id),
          x: currentX,
          y: currentY,
          width: ACTOR_W,
          height: ACTOR_H,
        });
        actorCenterX.set(actor.id, currentX + ACTOR_W / 2);
        actorCenterY.set(actor.id, currentY + ACTOR_H / 2);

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
              x:
                currentX + ACTOR_W + toolOffsetX + colIdx * (TOOL_W + toolGapX),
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

      const isLastSubRow = subIdx === subRows.length - 1;
      currentY += maxRowHeight + (isLastSubRow ? layerGap : subRowGap);
    }
  }

  const contentWidth = Math.max(720, -minLeft * 2);
  const centerShiftX = PADDING + contentWidth / 2;
  for (const box of actorPlacement.values()) {
    box.x += centerShiftX;
  }
  for (const box of toolPlacement.values()) {
    box.x += centerShiftX;
  }

  return finalizePlacedScene(
    'hierarchy',
    graph,
    actorPlacement,
    toolPlacement,
    includeTools,
  );
}

function computeRadialLayout(
  graph: SessionGraphModel,
  includeTools = true,
): PositionedGraphScene {
  const centerActor =
    graph.actors.find((a) => a.kind === 'agent') ?? graph.actors[0];
  const outerActors = graph.actors.filter((a) => a.id !== centerActor?.id);
  const toolsByAgent = includeTools
    ? groupToolsByAgent(graph.tools)
    : new Map<string, GraphToolNode[]>();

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

  const useTwoRings = outerActors.length > RADIAL_INNER_RING_LIMIT;
  const innerCount = useTwoRings
    ? Math.min(
        RADIAL_INNER_RING_MAX_ACTORS,
        Math.ceil(outerActors.length * 0.4),
      )
    : outerActors.length;
  const ring1 = outerActors.slice(0, innerCount);
  const ring2 = outerActors.slice(innerCount);

  const ring1Circ =
    ring1.length > 0
      ? Math.ceil((ring1.length * (ACTOR_W + 76)) / (2 * Math.PI))
      : 0;
  const innerRadius = Math.max(centerRadius + 150, ring1Circ, 260);
  const outerToolDist = Math.max(170, ACTOR_W / 2 + TOOL_W / 2 + 48);
  const ring1HasTools =
    includeTools &&
    ring1.some((actor) => (toolsByAgent.get(actor.id)?.length ?? 0) > 0);
  const ring2Circ =
    ring2.length > 0
      ? Math.ceil((ring2.length * (ACTOR_W + 76)) / (2 * Math.PI))
      : 0;
  const minOuterRadius = ring1HasTools
    ? innerRadius + outerToolDist + TOOL_W / 2 + ACTOR_W / 2 + 48
    : innerRadius + ACTOR_W + 64;
  const outerRadius = Math.max(minOuterRadius, ring2Circ);

  const placeRing = (
    actorsInRing: readonly GraphActorNode[],
    radius: number,
    angleOffset: number,
  ) => {
    for (let i = 0; i < actorsInRing.length; i += 1) {
      const actor = actorsInRing[i];
      if (!actor) {
        continue;
      }
      const angle =
        -Math.PI / 2 + angleOffset + (i * 2 * Math.PI) / actorsInRing.length;
      const ax = Math.cos(angle) * radius;
      const ay = Math.sin(angle) * radius;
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
  };

  placeRing(ring1, innerRadius, 0);
  if (ring2.length > 0) {
    placeRing(ring2, outerRadius, Math.PI / ring2.length);
  }

  return finalizePlacedScene(
    'radial',
    graph,
    actorPlacement,
    toolPlacement,
    includeTools,
  );
}

export function computePositionedGraph(
  graph: SessionGraphModel,
  layout: GraphLayoutId,
  options?: PositionedGraphOptions,
): PositionedGraphScene {
  const includeTools = options?.includeTools ?? true;
  if (graph.actors.length === 0) {
    return {
      layout,
      width: MIN_CANVAS_WIDTH,
      height: MIN_CANVAS_HEIGHT,
      actors: [],
      tools: [],
      edges: [],
      tethers: [],
    };
  }
  if (layout === 'radial') {
    return computeRadialLayout(graph, includeTools);
  }
  return computeHierarchyLayout(graph, includeTools);
}

function clampDragCoord(value: number): number {
  return round(Math.min(MAX_DRAG_COORD, Math.max(-MAX_DRAG_COORD, value)));
}

function hasOwnOverrideKey(
  overrides: GraphPositionOverrides,
  key: string,
): boolean {
  return Object.hasOwn(overrides, key);
}

export function computeAlignmentSnap(
  moving: Rect2D,
  others: readonly Rect2D[],
  threshold = 6,
): AlignmentSnapResult {
  const xAnchors = [0, moving.width / 2, moving.width];
  const yAnchors = [0, moving.height / 2, moving.height];

  let bestDx = threshold + 1;
  let bestX = moving.x;
  let xGuide: AlignmentGuide | null = null;

  let bestDy = threshold + 1;
  let bestY = moving.y;
  let yGuide: AlignmentGuide | null = null;

  for (const other of others) {
    const otherXs = [other.x, other.x + other.width / 2, other.x + other.width];
    for (const anchor of xAnchors) {
      for (const targetX of otherXs) {
        const diff = targetX - (moving.x + anchor);
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDx)) {
          bestDx = diff;
          bestX = moving.x + diff;
          xGuide = {
            axis: 'x',
            position: round(targetX),
            start: round(Math.min(moving.y, other.y) - GUIDE_OVERHANG),
            end: round(
              Math.max(moving.y + moving.height, other.y + other.height) +
                GUIDE_OVERHANG,
            ),
          };
        }
      }
    }

    const otherYs = [
      other.y,
      other.y + other.height / 2,
      other.y + other.height,
    ];
    for (const anchor of yAnchors) {
      for (const targetY of otherYs) {
        const diff = targetY - (moving.y + anchor);
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDy)) {
          bestDy = diff;
          bestY = moving.y + diff;
          yGuide = {
            axis: 'y',
            position: round(targetY),
            start: round(Math.min(moving.x, other.x) - GUIDE_OVERHANG),
            end: round(
              Math.max(moving.x + moving.width, other.x + other.width) +
                GUIDE_OVERHANG,
            ),
          };
        }
      }
    }
  }

  const guides: AlignmentGuide[] = [];
  if (xGuide) {
    guides.push({
      ...xGuide,
      start: round(Math.min(xGuide.start, bestY - GUIDE_OVERHANG)),
      end: round(Math.max(xGuide.end, bestY + moving.height + GUIDE_OVERHANG)),
    });
  }
  if (yGuide) {
    guides.push({
      ...yGuide,
      start: round(Math.min(yGuide.start, bestX - GUIDE_OVERHANG)),
      end: round(Math.max(yGuide.end, bestX + moving.width + GUIDE_OVERHANG)),
    });
  }

  return { x: round(bestX), y: round(bestY), guides };
}

export function resolveDragCollisionOverrides(
  baseScene: PositionedGraphScene,
  currentOverrides: GraphPositionOverrides,
  draggedKey: string,
  desiredPos: Point2D,
  gap = MIN_BOX_GAP,
): DragCollisionResult {
  const positioned = applyPositionOverrides(baseScene, currentOverrides);
  const clampedDesired: Point2D = {
    x: clampDragCoord(desiredPos.x),
    y: clampDragCoord(desiredPos.y),
  };

  const draggedActor = positioned.actors.find(
    (a) => actorPositionKey(a.actor.id) === draggedKey,
  );
  const draggedTool = positioned.tools.find(
    (t) => toolPositionKey(t.tool.id) === draggedKey,
  );

  if (!draggedActor && !draggedTool) {
    return { overrides: currentOverrides, collidedKeys: [] };
  }

  const draggedActorDelta: Point2D = draggedActor
    ? {
        x: clampedDesired.x - draggedActor.x,
        y: clampedDesired.y - draggedActor.y,
      }
    : { x: 0, y: 0 };

  const actorBoxes: MutableOverlapBox[] = positioned.actors.map((box) => {
    const key = actorPositionKey(box.actor.id);
    const isDragged = key === draggedKey;
    return {
      id: key,
      x: isDragged ? clampedDesired.x : box.x,
      y: isDragged ? clampedDesired.y : box.y,
      width: box.width,
      height: box.height,
      pinned: isDragged,
    };
  });

  const actorById = new Map<string, MutableOverlapBox>();
  for (const box of actorBoxes) {
    actorById.set(box.id.slice('actor:'.length), box);
  }

  const actorStart = new Map<string, Point2D>();
  for (const box of actorBoxes) {
    actorStart.set(box.id, { x: box.x, y: box.y });
  }

  const toolBoxes: Array<
    MutableOverlapBox & {
      readonly agentId: string;
      readonly followParent: boolean;
      readonly startX: number;
      readonly startY: number;
    }
  > = positioned.tools.map((box) => {
    const key = toolPositionKey(box.tool.id);
    const isDragged = key === draggedKey;
    const isOwnOverride = hasOwnOverrideKey(currentOverrides, key);
    const followParent = !isDragged && !isOwnOverride;
    const movedWithDraggedParent =
      followParent &&
      draggedActor !== undefined &&
      box.tool.agentId === draggedActor.actor.id;

    const x = isDragged
      ? clampedDesired.x
      : movedWithDraggedParent
        ? box.x + draggedActorDelta.x
        : box.x;
    const y = isDragged
      ? clampedDesired.y
      : movedWithDraggedParent
        ? box.y + draggedActorDelta.y
        : box.y;

    return {
      id: key,
      agentId: box.tool.agentId,
      followParent,
      startX: x,
      startY: y,
      x,
      y,
      width: box.width,
      height: box.height,
      pinned: isDragged || movedWithDraggedParent,
    };
  });

  const actorPrePassA = new Map<string, Point2D>();
  for (const box of actorBoxes) {
    actorPrePassA.set(box.id, { x: box.x, y: box.y });
  }

  // Pass A: separa atores primeiro para que atores empurrados carreguem suas pílulas de ferramenta.
  resolveBoxOverlaps(actorBoxes, gap, false);

  for (const tool of toolBoxes) {
    if (!tool.followParent || tool.pinned) {
      continue;
    }
    const parentKey = actorPositionKey(tool.agentId);
    const parentBox = actorById.get(tool.agentId);
    const prev = actorPrePassA.get(parentKey);
    if (!parentBox || !prev) {
      continue;
    }
    tool.x += parentBox.x - prev.x;
    tool.y += parentBox.y - prev.y;
  }

  // Pass B: separa colisões restantes entre pílulas de ferramenta e atores.
  const actorPrePassB = new Map<string, Point2D>();
  for (const box of actorBoxes) {
    actorPrePassB.set(box.id, { x: box.x, y: box.y });
  }
  const toolPrePassB = new Map<string, Point2D>();
  for (const tool of toolBoxes) {
    toolPrePassB.set(tool.id, { x: tool.x, y: tool.y });
  }

  const allBoxes: MutableOverlapBox[] = [...actorBoxes, ...toolBoxes];
  resolveBoxOverlaps(allBoxes, gap, false);

  // Se um ator não-arrastado foi empurrado no Pass B, reposiciona suas pílulas
  // filhas a partir da posição pré-Pass B (evita duplo deslocamento e desacoplamento).
  let movedParentInPassB = false;
  for (const tool of toolBoxes) {
    if (!tool.followParent || tool.pinned) {
      continue;
    }
    const parentKey = actorPositionKey(tool.agentId);
    const parentBox = actorById.get(tool.agentId);
    const prevParent = actorPrePassB.get(parentKey);
    const prevTool = toolPrePassB.get(tool.id);
    if (!parentBox || !prevParent || !prevTool) {
      continue;
    }
    const dx = parentBox.x - prevParent.x;
    const dy = parentBox.y - prevParent.y;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
      tool.x = prevTool.x + dx;
      tool.y = prevTool.y + dy;
      movedParentInPassB = true;
    }
  }

  if (movedParentInPassB) {
    const pinnedActors = actorBoxes.map((b) => ({ ...b, pinned: true }));
    const settleBoxes: MutableOverlapBox[] = [...pinnedActors, ...toolBoxes];
    resolveBoxOverlaps(settleBoxes, gap, false);
  }

  const nextOverrides: Record<string, Point2D> = {
    ...currentOverrides,
    [draggedKey]: clampedDesired,
  };
  const collidedKeys: string[] = [];

  for (const box of actorBoxes) {
    if (box.id === draggedKey) {
      continue;
    }
    const orig = actorStart.get(box.id);
    if (!orig) {
      continue;
    }
    if (Math.abs(box.x - orig.x) > 0.01 || Math.abs(box.y - orig.y) > 0.01) {
      nextOverrides[box.id] = {
        x: clampDragCoord(box.x),
        y: clampDragCoord(box.y),
      };
      collidedKeys.push(box.id);
    }
  }

  for (const tool of toolBoxes) {
    if (tool.id === draggedKey || tool.pinned) {
      continue;
    }
    const parentKey = actorPositionKey(tool.agentId);
    const parentBox = actorById.get(tool.agentId);
    const parentOrig = actorStart.get(parentKey);
    const parentDx = parentBox && parentOrig ? parentBox.x - parentOrig.x : 0;
    const parentDy = parentBox && parentOrig ? parentBox.y - parentOrig.y : 0;

    if (tool.followParent) {
      const residualX = tool.x - (tool.startX + parentDx);
      const residualY = tool.y - (tool.startY + parentDy);
      if (Math.abs(residualX) > 0.01 || Math.abs(residualY) > 0.01) {
        nextOverrides[tool.id] = {
          x: clampDragCoord(tool.x),
          y: clampDragCoord(tool.y),
        };
        collidedKeys.push(tool.id);
      }
      continue;
    }

    if (
      Math.abs(tool.x - tool.startX) > 0.01 ||
      Math.abs(tool.y - tool.startY) > 0.01
    ) {
      nextOverrides[tool.id] = {
        x: clampDragCoord(tool.x),
        y: clampDragCoord(tool.y),
      };
      collidedKeys.push(tool.id);
    }
  }

  return { overrides: nextOverrides, collidedKeys };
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
    const nextY = round(override.y);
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

  const edges: PositionedEdgePath[] = scene.edges.map((edge) => {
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

  const layoutMin = minBoundsForLayout(scene.layout);
  const bounds = computeSceneBounds(
    actors,
    tools,
    layoutMin.width,
    layoutMin.height,
  );
  return {
    ...scene,
    width: bounds.width,
    height: bounds.height,
    actors,
    tools,
    edges,
    tethers,
  };
}

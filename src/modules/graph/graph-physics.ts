import {
  actorPositionKey,
  applyPositionOverrides,
  type GraphPositionOverrides,
  type Point2D,
  type PositionedGraphScene,
  resolveDragCollisionOverrides,
  toolPositionKey,
} from './graph-layouts';

export const GRAPH_PHYSICS_CONFIG = {
  FIXED_STEP_MS: 1000 / 60,
  MAX_SUB_STEPS: 2,
  SPRING_VELOCITY_DECAY: 0.55,
  SPRING_STIFFNESS: 0.24,
  MAX_TOOL_TETHER_LAG_PX: 36,
  ALPHA_TARGET_DRAG: 0.2,
  ALPHA_TARGET_REST: 0.0,
  NEIGHBOR_COUPLE_FACTOR: 0.35,
  MAX_NEIGHBOR_TUG_PX: 8,
  EMA_VELOCITY_WEIGHT: 0.6,
  GLIDE_VELOCITY_DECAY: 0.22,
  MIN_THROW_SPEED: 1.8,
  MAX_THROW_SPEED: 22,
  STALE_THROW_MS: 110,
  COLLISION_RESTITUTION_DAMP: 0.55,
  SLEEP_VELOCITY_EPS: 0.08,
  SLEEP_POSITION_EPS: 0.15,
  RENDER_COMMIT_EPS: 0.05,
  WHEEL_ZOOM_SENSITIVITY: Math.log(1.15) / 100,
  WHEEL_LINE_HEIGHT_PX: 33,
  WHEEL_PAGE_HEIGHT_PX: 300,
  WHEEL_STREAK_WINDOW_MS: 180,
  WHEEL_STREAK_MIN_DELTA_PX: 40,
  WHEEL_STREAK_BOOST_STEP: 0.12,
  WHEEL_STREAK_MAX_BOOST: 1.48,
  WHEEL_PAN_MULTIPLIER: 1.0,
  CAMERA_ZOOM_LERP_RATE: 24,
  CAMERA_PAN_LERP_RATE: 22,
  CAMERA_PAN_FRICTION: 8.5,
  CAMERA_MIN_FLICK_SPEED: 0.18,
  CAMERA_MAX_FLICK_SPEED: 3.2,
  CAMERA_STOP_SPEED: 0.025,
  CAMERA_PAN_EMA_WEIGHT: 0.55,
  LOD_COMPACT_ZOOM: 0.58,
} as const;

const MAX_COORD = 48_000;
const ALPHA_LERP_RATE = 0.08;
const MIN_EMA_DT_TICKS = 0.5;
const TETHER_VEL_RATIO_LIMIT = 0.3;

export interface PhysicsEdgeRef {
  readonly fromNodeId: string;
  readonly toNodeId: string;
}

export interface PhysicsDragSnapshot {
  readonly renderOverrides: GraphPositionOverrides;
  readonly committedOverrides: GraphPositionOverrides;
  readonly collidedKeys: readonly string[];
}

export interface PhysicsFrameResult extends PhysicsDragSnapshot {
  readonly sleeping: boolean;
  readonly changed: boolean;
}

interface PhysicsBody {
  readonly key: string;
  readonly kind: 'actor' | 'tool';
  readonly id: string;
  readonly parentActorId: string | null;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  vx: number;
  vy: number;
  fx: number | null;
  fy: number | null;
  emaVx: number;
  emaVy: number;
  lastMoveTs: number;
  relOffsetX: number;
  relOffsetY: number;
  followParent: boolean;
  gliding: boolean;
  degree: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clampCoord(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(MAX_COORD, Math.max(-MAX_COORD, value));
}

function integrateSpring(
  body: PhysicsBody,
  targetX: number,
  targetY: number,
): number {
  const prevX = body.x;
  const prevY = body.y;
  const decayFactor = 1 - GRAPH_PHYSICS_CONFIG.SPRING_VELOCITY_DECAY;
  body.vx =
    (body.vx + (targetX - body.x) * GRAPH_PHYSICS_CONFIG.SPRING_STIFFNESS) *
    decayFactor;
  body.vy =
    (body.vy + (targetY - body.y) * GRAPH_PHYSICS_CONFIG.SPRING_STIFFNESS) *
    decayFactor;
  body.x += body.vx;
  body.y += body.vy;
  return Math.hypot(body.x - prevX, body.y - prevY);
}

function clampToolTetherLag(
  body: PhysicsBody,
  targetX: number,
  targetY: number,
): void {
  const dx = body.x - targetX;
  const dy = body.y - targetY;
  const dist = Math.hypot(dx, dy);
  if (dist <= GRAPH_PHYSICS_CONFIG.MAX_TOOL_TETHER_LAG_PX) {
    return;
  }
  const scale = GRAPH_PHYSICS_CONFIG.MAX_TOOL_TETHER_LAG_PX / dist;
  body.x = targetX + dx * scale;
  body.y = targetY + dy * scale;

  // Limita velocidade após salto brusco do pai para preservar amortecimento crítico sem overshoot.
  const maxSpeed =
    GRAPH_PHYSICS_CONFIG.MAX_TOOL_TETHER_LAG_PX * TETHER_VEL_RATIO_LIMIT;
  const speed = Math.hypot(body.vx, body.vy);
  if (speed > maxSpeed) {
    const vScale = maxSpeed / speed;
    body.vx *= vScale;
    body.vy *= vScale;
  }
}

export class GraphPhysicsEngine {
  private baseScene: PositionedGraphScene | null = null;
  private committedOverrides: GraphPositionOverrides = {};
  private readonly bodies = new Map<string, PhysicsBody>();
  private adjacency = new Map<string, Set<string>>();
  private collidedKeys: string[] = [];
  private activeDragKey: string | null = null;
  private dragStartPos: Point2D | null = null;
  private alpha = 0;
  private alphaTarget = 0;
  private accumulatorMs = 0;
  private sleeping = true;

  get isSleeping(): boolean {
    return this.sleeping;
  }

  get currentAlpha(): number {
    return this.alpha;
  }

  syncScene(
    baseScene: PositionedGraphScene,
    committedOverrides: GraphPositionOverrides,
    edges: readonly PhysicsEdgeRef[],
  ): void {
    this.baseScene = baseScene;
    this.committedOverrides = { ...committedOverrides };

    const positioned = applyPositionOverrides(baseScene, committedOverrides);
    const baseActorById = new Map(baseScene.actors.map((a) => [a.actor.id, a]));
    const baseToolById = new Map(baseScene.tools.map((t) => [t.tool.id, t]));
    const actorIds = new Set(positioned.actors.map((a) => a.actor.id));

    const nextAdjacency = new Map<string, Set<string>>();
    for (const actorId of actorIds) {
      nextAdjacency.set(actorId, new Set());
    }
    for (const edge of edges) {
      if (
        edge.fromNodeId === edge.toNodeId ||
        !actorIds.has(edge.fromNodeId) ||
        !actorIds.has(edge.toNodeId)
      ) {
        continue;
      }
      nextAdjacency.get(edge.fromNodeId)?.add(edge.toNodeId);
      nextAdjacency.get(edge.toNodeId)?.add(edge.fromNodeId);
    }
    this.adjacency = nextAdjacency;

    const childToolCount = new Map<string, number>();
    for (const tool of baseScene.tools) {
      childToolCount.set(
        tool.tool.agentId,
        (childToolCount.get(tool.tool.agentId) ?? 0) + 1,
      );
    }

    const activeKeys = new Set<string>();

    for (const actorBox of positioned.actors) {
      const id = actorBox.actor.id;
      const key = actorPositionKey(id);
      activeKeys.add(key);
      const degree = Math.max(
        1,
        (nextAdjacency.get(id)?.size ?? 0) + (childToolCount.get(id) ?? 0),
      );
      const existing = this.bodies.get(key);
      if (existing) {
        existing.degree = degree;
        if (key !== this.activeDragKey && !existing.gliding) {
          existing.anchorX = actorBox.x;
          existing.anchorY = actorBox.y;
          if (this.sleeping) {
            existing.x = actorBox.x;
            existing.y = actorBox.y;
            existing.vx = 0;
            existing.vy = 0;
          }
        }
        continue;
      }

      this.bodies.set(key, {
        key,
        kind: 'actor',
        id,
        parentActorId: null,
        x: actorBox.x,
        y: actorBox.y,
        anchorX: actorBox.x,
        anchorY: actorBox.y,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        emaVx: 0,
        emaVy: 0,
        lastMoveTs: 0,
        relOffsetX: 0,
        relOffsetY: 0,
        followParent: false,
        gliding: false,
        degree,
      });
    }

    for (const toolBox of positioned.tools) {
      const id = toolBox.tool.id;
      const key = toolPositionKey(id);
      activeKeys.add(key);
      const followParent = !Object.hasOwn(committedOverrides, key);
      const baseTool = baseToolById.get(id);
      const baseParent = baseActorById.get(toolBox.tool.agentId);
      const relOffsetX = baseTool && baseParent ? baseTool.x - baseParent.x : 0;
      const relOffsetY = baseTool && baseParent ? baseTool.y - baseParent.y : 0;

      const existing = this.bodies.get(key);
      if (existing) {
        existing.followParent = followParent;
        existing.relOffsetX = relOffsetX;
        existing.relOffsetY = relOffsetY;
        if (key !== this.activeDragKey && !existing.gliding) {
          existing.anchorX = toolBox.x;
          existing.anchorY = toolBox.y;
          if (this.sleeping) {
            existing.x = toolBox.x;
            existing.y = toolBox.y;
            existing.vx = 0;
            existing.vy = 0;
          }
        }
        continue;
      }

      this.bodies.set(key, {
        key,
        kind: 'tool',
        id,
        parentActorId: toolBox.tool.agentId,
        x: toolBox.x,
        y: toolBox.y,
        anchorX: toolBox.x,
        anchorY: toolBox.y,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        emaVx: 0,
        emaVy: 0,
        lastMoveTs: 0,
        relOffsetX,
        relOffsetY,
        followParent,
        gliding: false,
        degree: 1,
      });
    }

    for (const key of this.bodies.keys()) {
      if (!activeKeys.has(key)) {
        this.bodies.delete(key);
        if (this.activeDragKey === key) {
          this.activeDragKey = null;
          this.dragStartPos = null;
        }
      }
    }
  }

  beginDrag(key: string, x: number, y: number, timestampMs: number): void {
    const body = this.bodies.get(key);
    if (!body) {
      return;
    }
    const clampedX = clampCoord(x);
    const clampedY = clampCoord(y);
    body.fx = clampedX;
    body.fy = clampedY;
    body.x = clampedX;
    body.y = clampedY;
    body.vx = 0;
    body.vy = 0;
    body.emaVx = 0;
    body.emaVy = 0;
    body.gliding = false;
    body.lastMoveTs = timestampMs;
    if (body.kind === 'tool') {
      body.followParent = false;
    }

    this.activeDragKey = key;
    this.dragStartPos = { x: clampedX, y: clampedY };
    this.alphaTarget = GRAPH_PHYSICS_CONFIG.ALPHA_TARGET_DRAG;
    this.alpha = Math.max(this.alpha, GRAPH_PHYSICS_CONFIG.ALPHA_TARGET_DRAG);
    this.sleeping = false;
    this.accumulatorMs = 0;
  }

  moveDrag(
    key: string,
    nextX: number,
    nextY: number,
    timestampMs: number,
    options?: { readonly sampleVelocity?: boolean },
  ): PhysicsDragSnapshot {
    const body = this.bodies.get(key);
    if (!body || !this.baseScene) {
      return {
        renderOverrides: this.buildRenderOverrides(),
        committedOverrides: this.committedOverrides,
        collidedKeys: this.collidedKeys,
      };
    }

    const clampedX = clampCoord(nextX);
    const clampedY = clampCoord(nextY);
    const prevX = body.fx ?? body.x;
    const prevY = body.fy ?? body.y;
    const sampleVelocity = options?.sampleVelocity ?? true;
    if (sampleVelocity) {
      const dtTicks = Math.max(
        (timestampMs - body.lastMoveTs) / GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS,
        MIN_EMA_DT_TICKS,
      );
      const instVx = (clampedX - prevX) / dtTicks;
      const instVy = (clampedY - prevY) / dtTicks;
      const w = GRAPH_PHYSICS_CONFIG.EMA_VELOCITY_WEIGHT;
      body.emaVx = w * instVx + (1 - w) * body.emaVx;
      body.emaVy = w * instVy + (1 - w) * body.emaVy;
    }
    body.fx = clampedX;
    body.fy = clampedY;
    body.lastMoveTs = timestampMs;
    body.x = clampedX;
    body.y = clampedY;
    body.anchorX = clampedX;
    body.anchorY = clampedY;

    const collision = resolveDragCollisionOverrides(
      this.baseScene,
      this.committedOverrides,
      key,
      { x: clampedX, y: clampedY },
    );
    this.committedOverrides = collision.overrides;
    this.applyCollisionAnchors(
      key,
      collision.overrides,
      collision.collidedKeys,
    );
    this.collidedKeys = [...collision.collidedKeys];
    this.sleeping = false;

    return {
      renderOverrides: this.buildRenderOverrides(),
      committedOverrides: this.committedOverrides,
      collidedKeys: this.collidedKeys,
    };
  }

  endDrag(
    key: string,
    timestampMs: number,
    options: { readonly allowInertia: boolean },
  ): void {
    const body = this.bodies.get(key);
    if (this.activeDragKey === key) {
      this.activeDragKey = null;
      this.dragStartPos = null;
    }
    this.alphaTarget = GRAPH_PHYSICS_CONFIG.ALPHA_TARGET_REST;
    this.collidedKeys = [];

    if (!body) {
      return;
    }
    body.fx = null;
    body.fy = null;

    const stale =
      timestampMs - body.lastMoveTs > GRAPH_PHYSICS_CONFIG.STALE_THROW_MS;
    const speed = Math.hypot(body.emaVx, body.emaVy);
    if (
      !options.allowInertia ||
      stale ||
      speed < GRAPH_PHYSICS_CONFIG.MIN_THROW_SPEED
    ) {
      body.vx = 0;
      body.vy = 0;
      body.gliding = false;
    } else {
      const clampedSpeed = Math.min(
        speed,
        GRAPH_PHYSICS_CONFIG.MAX_THROW_SPEED,
      );
      const scale = clampedSpeed / speed;
      body.vx = body.emaVx * scale;
      body.vy = body.emaVy * scale;
      body.gliding = true;
      this.sleeping = false;
    }

    body.emaVx = 0;
    body.emaVy = 0;
  }

  stepFrame(deltaMs: number): PhysicsFrameResult {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      return {
        renderOverrides: this.buildRenderOverrides(),
        committedOverrides: this.committedOverrides,
        collidedKeys: this.collidedKeys,
        sleeping: this.sleeping,
        changed: false,
      };
    }
    if (this.sleeping || !this.baseScene) {
      return {
        renderOverrides: this.buildRenderOverrides(),
        committedOverrides: this.committedOverrides,
        collidedKeys: this.collidedKeys,
        sleeping: true,
        changed: false,
      };
    }

    this.accumulatorMs += Math.max(0, deltaMs);
    let steps = 0;
    let maxDisplacement = 0;
    const stepCollided = new Set<string>();

    while (
      this.accumulatorMs >= GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS &&
      steps < GRAPH_PHYSICS_CONFIG.MAX_SUB_STEPS
    ) {
      this.accumulatorMs -= GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS;
      steps += 1;
      const stepDisp = this.stepOnce(stepCollided);
      if (stepDisp > maxDisplacement) {
        maxDisplacement = stepDisp;
      }
    }

    if (
      steps >= GRAPH_PHYSICS_CONFIG.MAX_SUB_STEPS &&
      this.accumulatorMs >= GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS
    ) {
      this.accumulatorMs = 0;
    }

    if (steps === 0) {
      return {
        renderOverrides: this.buildRenderOverrides(),
        committedOverrides: this.committedOverrides,
        collidedKeys: this.collidedKeys,
        sleeping: this.sleeping,
        changed: false,
      };
    }

    if (this.activeDragKey === null) {
      this.collidedKeys = [...stepCollided];
    }

    if (this.canSleep()) {
      this.snapToRest();
      this.sleeping = true;
      this.accumulatorMs = 0;
      this.collidedKeys = [];
      return {
        renderOverrides: this.buildRenderOverrides(),
        committedOverrides: this.committedOverrides,
        collidedKeys: this.collidedKeys,
        sleeping: true,
        changed: true,
      };
    }

    return {
      renderOverrides: this.buildRenderOverrides(),
      committedOverrides: this.committedOverrides,
      collidedKeys: this.collidedKeys,
      sleeping: false,
      changed: maxDisplacement > GRAPH_PHYSICS_CONFIG.RENDER_COMMIT_EPS,
    };
  }

  private stepOnce(stepCollided: Set<string>): number {
    this.alpha += (this.alphaTarget - this.alpha) * ALPHA_LERP_RATE;
    let maxDisp = 0;

    // 1. Corpos em deslize inercial após arremesso.
    if (this.baseScene) {
      const glideDecay = 1 - GRAPH_PHYSICS_CONFIG.GLIDE_VELOCITY_DECAY;
      for (const body of this.bodies.values()) {
        if (!body.gliding) {
          continue;
        }
        const prevX = body.x;
        const prevY = body.y;
        const desiredX = clampCoord(body.anchorX + body.vx);
        const desiredY = clampCoord(body.anchorY + body.vy);
        body.vx *= glideDecay;
        body.vy *= glideDecay;

        const collision = resolveDragCollisionOverrides(
          this.baseScene,
          this.committedOverrides,
          body.key,
          { x: desiredX, y: desiredY },
        );
        this.committedOverrides = collision.overrides;
        const resolved = collision.overrides[body.key];
        body.anchorX = resolved ? resolved.x : desiredX;
        body.anchorY = resolved ? resolved.y : desiredY;
        body.x = body.anchorX;
        body.y = body.anchorY;
        this.applyCollisionAnchors(
          body.key,
          collision.overrides,
          collision.collidedKeys,
        );

        if (collision.collidedKeys.length > 0) {
          body.vx *= GRAPH_PHYSICS_CONFIG.COLLISION_RESTITUTION_DAMP;
          body.vy *= GRAPH_PHYSICS_CONFIG.COLLISION_RESTITUTION_DAMP;
          for (const ck of collision.collidedKeys) {
            stepCollided.add(ck);
          }
        }

        maxDisp = Math.max(maxDisp, Math.hypot(body.x - prevX, body.y - prevY));
        if (
          Math.hypot(body.vx, body.vy) < GRAPH_PHYSICS_CONFIG.SLEEP_VELOCITY_EPS
        ) {
          body.vx = 0;
          body.vy = 0;
          body.gliding = false;
        }
      }
    }

    // 2. Atores vizinhos de 1º grau com tração elástica ponderada por viés topológico.
    const draggedBody = this.activeDragKey
      ? this.bodies.get(this.activeDragKey)
      : undefined;
    const draggedActor =
      draggedBody && draggedBody.kind === 'actor' ? draggedBody : undefined;
    const draggedNeighbors = draggedActor
      ? this.adjacency.get(draggedActor.id)
      : undefined;
    const dragDx =
      draggedActor && this.dragStartPos
        ? draggedActor.x - this.dragStartPos.x
        : 0;
    const dragDy =
      draggedActor && this.dragStartPos
        ? draggedActor.y - this.dragStartPos.y
        : 0;
    const dragDist = Math.hypot(dragDx, dragDy);

    for (const body of this.bodies.values()) {
      if (
        body.kind !== 'actor' ||
        body.key === this.activeDragKey ||
        body.gliding
      ) {
        continue;
      }
      let targetX = body.anchorX;
      let targetY = body.anchorY;

      if (draggedActor && draggedNeighbors?.has(body.id) && dragDist > 0.001) {
        const bias = draggedActor.degree / (draggedActor.degree + body.degree);
        const rawMag =
          dragDist * GRAPH_PHYSICS_CONFIG.NEIGHBOR_COUPLE_FACTOR * bias;
        const tugMag =
          GRAPH_PHYSICS_CONFIG.MAX_NEIGHBOR_TUG_PX *
          Math.tanh(rawMag / GRAPH_PHYSICS_CONFIG.MAX_NEIGHBOR_TUG_PX);
        const scale = tugMag / dragDist;
        targetX += dragDx * scale;
        targetY += dragDy * scale;
      }

      maxDisp = Math.max(maxDisp, integrateSpring(body, targetX, targetY));
    }

    // 3. Pílulas de ferramentas seguem seus pais com mola criticamente amortecida.
    for (const body of this.bodies.values()) {
      if (
        body.kind !== 'tool' ||
        body.key === this.activeDragKey ||
        body.gliding
      ) {
        continue;
      }
      const { x: targetX, y: targetY } = this.getToolTarget(body);
      maxDisp = Math.max(maxDisp, integrateSpring(body, targetX, targetY));
      if (body.followParent) {
        clampToolTetherLag(body, targetX, targetY);
      }
    }

    return maxDisp;
  }

  private getToolTarget(body: PhysicsBody): Point2D {
    if (body.followParent && body.parentActorId) {
      const parent = this.bodies.get(actorPositionKey(body.parentActorId));
      if (parent) {
        return {
          x: parent.x + body.relOffsetX,
          y: parent.y + body.relOffsetY,
        };
      }
    }
    return { x: body.anchorX, y: body.anchorY };
  }

  private applyCollisionAnchors(
    draggedKey: string,
    overrides: GraphPositionOverrides,
    collidedKeys: readonly string[],
  ): void {
    for (const ck of collidedKeys) {
      if (ck === draggedKey) {
        continue;
      }
      const neighbor = this.bodies.get(ck);
      const nextPos = overrides[ck];
      if (!neighbor || !nextPos) {
        continue;
      }
      // Preserva (x, y) atual para que o vizinho deslize suavemente até a âncora sem teleporte.
      neighbor.anchorX = nextPos.x;
      neighbor.anchorY = nextPos.y;
      if (neighbor.kind === 'tool') {
        neighbor.followParent = false;
      }
    }
  }

  private canSleep(): boolean {
    if (this.activeDragKey !== null) {
      return false;
    }
    for (const body of this.bodies.values()) {
      if (body.gliding) {
        return false;
      }
      if (
        Math.hypot(body.vx, body.vy) >= GRAPH_PHYSICS_CONFIG.SLEEP_VELOCITY_EPS
      ) {
        return false;
      }
      const target =
        body.kind === 'tool'
          ? this.getToolTarget(body)
          : { x: body.anchorX, y: body.anchorY };
      if (
        Math.hypot(target.x - body.x, target.y - body.y) >=
        GRAPH_PHYSICS_CONFIG.SLEEP_POSITION_EPS
      ) {
        return false;
      }
    }
    return true;
  }

  private snapToRest(): void {
    for (const body of this.bodies.values()) {
      if (body.kind === 'actor') {
        body.x = body.anchorX;
        body.y = body.anchorY;
        body.vx = 0;
        body.vy = 0;
      }
    }
    for (const body of this.bodies.values()) {
      if (body.kind === 'tool') {
        const target = this.getToolTarget(body);
        body.x = target.x;
        body.y = target.y;
        body.anchorX = target.x;
        body.anchorY = target.y;
        body.vx = 0;
        body.vy = 0;
      }
    }
  }

  private buildRenderOverrides(): GraphPositionOverrides {
    if (this.sleeping) {
      return { ...this.committedOverrides };
    }
    const out: Record<string, Point2D> = { ...this.committedOverrides };
    for (const body of this.bodies.values()) {
      if (body.kind === 'actor') {
        if (
          Math.abs(body.x - body.anchorX) >
            GRAPH_PHYSICS_CONFIG.RENDER_COMMIT_EPS ||
          Math.abs(body.y - body.anchorY) >
            GRAPH_PHYSICS_CONFIG.RENDER_COMMIT_EPS ||
          Object.hasOwn(this.committedOverrides, body.key)
        ) {
          out[body.key] = { x: round1(body.x), y: round1(body.y) };
        }
        continue;
      }

      if (!body.followParent) {
        out[body.key] = { x: round1(body.x), y: round1(body.y) };
        continue;
      }

      const parent = body.parentActorId
        ? this.bodies.get(actorPositionKey(body.parentActorId))
        : undefined;
      if (!parent) {
        continue;
      }
      const expectedX = parent.x + body.relOffsetX;
      const expectedY = parent.y + body.relOffsetY;
      if (
        Math.abs(body.x - expectedX) > GRAPH_PHYSICS_CONFIG.RENDER_COMMIT_EPS ||
        Math.abs(body.y - expectedY) > GRAPH_PHYSICS_CONFIG.RENDER_COMMIT_EPS ||
        Object.hasOwn(this.committedOverrides, body.key)
      ) {
        out[body.key] = { x: round1(body.x), y: round1(body.y) };
      }
    }
    return out;
  }
}

import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  formatEstimatedCost,
  formatShare,
  formatTokenCount,
} from '../../core/domain/usage-format';
import { ActivityIcon } from '../../shared/components/Icons';
import {
  getActorDisplayLabel,
  getActorKindLabel,
  getActorPhaseLabel,
  getEdgeLabelLocale,
  useI18n,
} from '../../shared/i18n';
import type {
  GraphActorNode,
  GraphLayoutId,
  SessionGraphModel,
} from '../../shared/ipc/contracts';
import { type ConnectorDisplayMode, GraphToolbar } from './GraphToolbar';
import {
  type AlignmentGuide,
  actorPositionKey,
  applyPositionOverrides,
  computeAlignmentSnap,
  computePositionedGraph,
  GRAPH_GRID_SNAP,
  type GraphPositionOverrides,
  type Point2D,
  type PositionedGraphScene,
  resolveDragCollisionOverrides,
  snapToGrid,
  toolPositionKey,
} from './graph-layouts';
import { GRAPH_PHYSICS_CONFIG, GraphPhysicsEngine } from './graph-physics';
import {
  hasOwnScope,
  loadStoredPositions,
  persistStoredPositions,
  type StoredPositionsMap,
} from './graph-position-storage';

export type GraphSelection =
  | { readonly kind: 'actor'; readonly id: string }
  | { readonly kind: 'tool'; readonly id: string }
  | {
      readonly kind: 'edge';
      readonly id: string;
      readonly fromNodeId: string;
      readonly toNodeId: string;
    };

interface SessionGraphCanvasProps {
  readonly graph: SessionGraphModel | null;
  readonly loading: boolean;
  readonly layout: GraphLayoutId;
  readonly selection: GraphSelection | null;
  readonly onSelect: (selection: GraphSelection | null) => void;
  readonly onChangeLayout: (layout: GraphLayoutId) => void;
  readonly onRefresh: () => void;
  readonly onClearSession?: () => void;
  readonly usageOpen?: boolean;
  readonly onToggleUsage?: () => void;
  readonly onOpenIntegration?: () => void;
  /** Sem projetos cadastrados, substitui a ação do estado vazio. */
  readonly onAddFirstProject?: () => void;
}

interface CanvasViewState {
  readonly zoom: number;
  readonly pan: Point2D;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.6;
const ZOOM_STEP = 0.15;
const PAN_STEP = 40;
const FIT_PADDING = 36;
const DRAG_THRESHOLD = 4;
/** Quem consumiu pouco ainda precisa de uma barra visível. */
const MIN_USAGE_OPACITY = 0.45;
const DEFAULT_VIEW: CanvasViewState = { zoom: 1, pan: { x: 0, y: 0 } };
const EMPTY_OVERRIDES: GraphPositionOverrides = {};

interface HoverState {
  readonly actorId: string | null;
  readonly toolId: string | null;
  readonly edgeId: string | null;
}

const EMPTY_HOVER: HoverState = {
  actorId: null,
  toolId: null,
  edgeId: null,
};

function isSameHoverState(a: HoverState, b: HoverState): boolean {
  return (
    a.actorId === b.actorId && a.toolId === b.toolId && a.edgeId === b.edgeId
  );
}

function resolveHoverFromTarget(target: EventTarget | null): HoverState {
  if (!(target instanceof Element)) {
    return EMPTY_HOVER;
  }
  const hit = target.closest(
    '[data-hover-edge], [data-hover-actor], [data-hover-tool]',
  );
  if (!hit) {
    return EMPTY_HOVER;
  }
  const edgeId = hit.getAttribute('data-hover-edge');
  if (edgeId) {
    return { actorId: null, toolId: null, edgeId };
  }
  const toolId = hit.getAttribute('data-hover-tool');
  if (toolId) {
    return {
      actorId: hit.getAttribute('data-hover-tool-agent'),
      toolId,
      edgeId: null,
    };
  }
  const actorId = hit.getAttribute('data-hover-actor');
  if (actorId) {
    return { actorId, toolId: null, edgeId: null };
  }
  return EMPTY_HOVER;
}

function isExpectedPointerCaptureError(error: unknown): boolean {
  return (
    (error instanceof DOMException || error instanceof Error) &&
    (error.name === 'NotFoundError' || error.name === 'InvalidStateError')
  );
}

function tryCapturePointer(element: Element | null, pointerId: number): void {
  try {
    element?.setPointerCapture?.(pointerId);
  } catch (error) {
    if (!isExpectedPointerCaptureError(error)) {
      throw error;
    }
  }
}

function tryReleasePointer(element: Element | null, pointerId: number): void {
  try {
    if (element?.hasPointerCapture?.(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch (error) {
    if (!isExpectedPointerCaptureError(error)) {
      throw error;
    }
  }
}

function clampZoom(value: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 1000) / 1000;
}

function roundPan(value: number): number {
  return Math.round(value * 10) / 10;
}

function isInteractiveMotionEnabled(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: no-preference)').matches
  );
}

function getTimestampMs(): number {
  return typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function actorStatusSymbol(
  status: GraphActorNode['status'],
  isActive: boolean,
): string {
  if (status === 'failed') {
    return '✕';
  }
  if (isActive || status === 'running') {
    return '●';
  }
  if (status === 'completed') {
    return '✓';
  }
  return '○';
}

function truncateSvg(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1)}…`;
}

function handleSvgKey(event: KeyboardEvent<SVGGElement>, action: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

function computeFitView(
  activeScene: PositionedGraphScene,
  container: HTMLDivElement | null,
): CanvasViewState {
  const viewportW = container?.clientWidth ?? 0;
  const viewportH = container?.clientHeight ?? 0;
  if (viewportW <= 0 || viewportH <= 0) {
    return DEFAULT_VIEW;
  }

  const boxes = [...activeScene.actors, ...activeScene.tools];
  let minX = 0;
  let minY = 0;
  let maxX = activeScene.width;
  let maxY = activeScene.height;

  if (boxes.length > 0) {
    minX = Math.min(...boxes.map((b) => b.x));
    minY = Math.min(...boxes.map((b) => b.y));
    maxX = Math.max(...boxes.map((b) => b.x + b.width));
    maxY = Math.max(...boxes.map((b) => b.y + b.height));
  }

  const bboxW = Math.max(1, maxX - minX);
  const bboxH = Math.max(1, maxY - minY);
  const availW = Math.max(1, viewportW - FIT_PADDING * 2);
  const availH = Math.max(1, viewportH - FIT_PADDING * 2);
  const nextZoom = clampZoom(Math.min(availW / bboxW, availH / bboxH));
  const nextX = Math.round(
    (viewportW - bboxW * nextZoom) / 2 - minX * nextZoom,
  );
  const nextY = Math.round(
    (viewportH - bboxH * nextZoom) / 2 - minY * nextZoom,
  );

  return { zoom: nextZoom, pan: { x: nextX, y: nextY } };
}

export function SessionGraphCanvas({
  graph,
  loading,
  layout,
  selection,
  usageOpen,
  onToggleUsage,
  onSelect,
  onChangeLayout,
  onRefresh,
  onClearSession,
  onOpenIntegration,
  onAddFirstProject,
}: SessionGraphCanvasProps) {
  const { locale, t } = useI18n();
  const usageByAgent = useMemo(
    () =>
      new Map(
        graph?.insights?.usage?.agents.map((agent) => [agent.agentId, agent]),
      ),
    [graph],
  );
  const [view, setView] = useState<CanvasViewState>(DEFAULT_VIEW);
  const [isPanning, setIsPanning] = useState(false);
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const [connectorMode, setConnectorMode] =
    useState<ConnectorDisplayMode>('clean');
  const [snapEnabled, setSnapEnabled] = useState(false);
  const [hoverState, setHoverStateInternal] = useState<HoverState>(EMPTY_HOVER);
  const hoverRef = useRef<HoverState>(EMPTY_HOVER);
  const lastPointerRef = useRef<{
    readonly clientX: number;
    readonly clientY: number;
  } | null>(null);
  const hoveredActorId = hoverState.actorId;
  const hoveredToolId = hoverState.toolId;
  const hoveredEdgeId = hoverState.edgeId;

  const setHoverState = useCallback((next: HoverState) => {
    if (isSameHoverState(hoverRef.current, next)) {
      return;
    }
    hoverRef.current = next;
    setHoverStateInternal(next);
  }, []);

  const clearHover = useCallback(() => {
    setHoverState(EMPTY_HOVER);
  }, [setHoverState]);

  const clearHoverAndPointer = useCallback(() => {
    lastPointerRef.current = null;
    clearHover();
  }, [clearHover]);

  const syncHoverFromTarget = useCallback(
    (target: EventTarget | null) => {
      setHoverState(resolveHoverFromTarget(target));
    },
    [setHoverState],
  );

  const syncHoverAtPoint = useCallback(
    (clientX: number, clientY: number, fallbackTarget: EventTarget | null) => {
      if (typeof document.elementFromPoint === 'function') {
        syncHoverFromTarget(document.elementFromPoint(clientX, clientY));
        return;
      }
      syncHoverFromTarget(fallbackTarget);
    },
    [syncHoverFromTarget],
  );

  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [alignmentGuides, setAlignmentGuides] = useState<
    readonly AlignmentGuide[]
  >([]);
  const [collidedKeys, setCollidedKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [overridesByScope, setOverridesByScope] = useState<StoredPositionsMap>(
    () => loadStoredPositions(),
  );
  const [renderOverrides, setRenderOverrides] =
    useState<GraphPositionOverrides | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<CanvasViewState>(DEFAULT_VIEW);
  const targetViewRef = useRef<CanvasViewState>(DEFAULT_VIEW);
  const zoomAnchorRef = useRef<Point2D | null>(null);
  const panVelocityRef = useRef<{ vx: number; vy: number }>({ vx: 0, vy: 0 });
  const wheelStreakRef = useRef<{ dir: number; count: number; lastTs: number }>(
    { dir: 0, count: 0, lastTs: 0 },
  );
  const spacePanRef = useRef(false);
  const overridesRef = useRef<StoredPositionsMap>(overridesByScope);
  const physicsRef = useRef<GraphPhysicsEngine | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastRafTsRef = useRef<number | null>(null);
  const pendingPersistRef = useRef(false);
  const tickRef = useRef<(nowMs: number) => void>(() => {});
  const panDragRef = useRef<{
    readonly pointerId: number;
    readonly buttonMask: 1 | 4;
    readonly isMiddlePan: boolean;
    readonly startX: number;
    readonly startY: number;
    readonly originX: number;
    readonly originY: number;
    lastX: number;
    lastY: number;
    lastTs: number;
    emaVx: number;
    emaVy: number;
    moved: boolean;
  } | null>(null);
  const cardDragRef = useRef<{
    readonly key: string;
    readonly kind: 'actor' | 'tool';
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    readonly originX: number;
    readonly originY: number;
    readonly dragOffsetX: number;
    readonly dragOffsetY: number;
    moved: boolean;
    captured: boolean;
    usePhysics: boolean;
  } | null>(null);
  const suppressClickKeyRef = useRef<string | null>(null);
  const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const prevResetKeyRef = useRef<string | null>(null);
  const pendingFitRef = useRef(true);

  const instanceId = useId();
  const gridPatternId = `${instanceId}-grid`;
  const arrowForwardId = `${instanceId}-arrow-forward`;
  const arrowReturnId = `${instanceId}-arrow-return`;
  const arrowNeutralId = `${instanceId}-arrow-neutral`;

  const sessionId = graph?.session?.id ?? null;
  const resetKey = `${sessionId ?? ''}:${layout}`;
  const resetKeyRef = useRef(resetKey);
  const isEmpty = !graph || graph.state === 'empty';
  const emptyAction = onAddFirstProject ?? onOpenIntegration;

  const commitCollidedKeys = useCallback((nextKeys: readonly string[]) => {
    setCollidedKeys((curr) => {
      if (nextKeys.length === 0) {
        return curr.size === 0 ? curr : new Set();
      }
      if (curr.size === nextKeys.length && nextKeys.every((k) => curr.has(k))) {
        return curr;
      }
      return new Set(nextKeys);
    });
  }, []);

  const stopRaf = useCallback(() => {
    if (
      rafIdRef.current !== null &&
      typeof cancelAnimationFrame === 'function'
    ) {
      cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = null;
    lastRafTsRef.current = null;
  }, []);

  const stopCameraMomentum = useCallback(() => {
    panVelocityRef.current = { vx: 0, vy: 0 };
    zoomAnchorRef.current = null;
  }, []);

  const commitViewImmediate = useCallback(
    (
      nextOrUpdater:
        | CanvasViewState
        | ((prev: CanvasViewState) => CanvasViewState),
    ) => {
      stopCameraMomentum();
      const next =
        typeof nextOrUpdater === 'function'
          ? nextOrUpdater(viewRef.current)
          : nextOrUpdater;
      viewRef.current = next;
      targetViewRef.current = next;
      setView(next);
    },
    [stopCameraMomentum],
  );

  const scheduleRaf = useCallback(() => {
    if (
      rafIdRef.current !== null ||
      typeof requestAnimationFrame !== 'function'
    ) {
      return;
    }
    rafIdRef.current = requestAnimationFrame((nowMs) => {
      tickRef.current(nowMs);
    });
  }, []);

  const animateViewTo = useCallback(
    (
      nextOrUpdater:
        | CanvasViewState
        | ((prev: CanvasViewState) => CanvasViewState),
      options?: { readonly anchor?: Point2D | null },
    ) => {
      const next =
        typeof nextOrUpdater === 'function'
          ? nextOrUpdater(targetViewRef.current)
          : nextOrUpdater;
      panVelocityRef.current = { vx: 0, vy: 0 };
      if (!isInteractiveMotionEnabled()) {
        zoomAnchorRef.current = null;
        viewRef.current = next;
        targetViewRef.current = next;
        setView(next);
        return;
      }
      zoomAnchorRef.current = options?.anchor ?? null;
      targetViewRef.current = next;
      scheduleRaf();
    },
    [scheduleRaf],
  );

  const zoomAroundCenter = useCallback(
    (targetZoomOrDelta: number, isAbsolute = false) => {
      const container = canvasRef.current;
      const rect = container?.getBoundingClientRect();
      const width =
        rect && rect.width > 0 ? rect.width : (container?.clientWidth ?? 0);
      const height =
        rect && rect.height > 0 ? rect.height : (container?.clientHeight ?? 0);
      const hasCenter = width > 0 && height > 0;
      const cx = width / 2;
      const cy = height / 2;
      animateViewTo(
        (base) => {
          const nextZoom = clampZoom(
            isAbsolute ? targetZoomOrDelta : base.zoom + targetZoomOrDelta,
          );
          if (nextZoom === base.zoom) {
            return base;
          }
          if (!hasCenter) {
            return { zoom: nextZoom, pan: base.pan };
          }
          return {
            zoom: nextZoom,
            pan: {
              x: roundPan(cx - (cx - base.pan.x) * (nextZoom / base.zoom)),
              y: roundPan(cy - (cy - base.pan.y) * (nextZoom / base.zoom)),
            },
          };
        },
        { anchor: hasCenter ? { x: cx, y: cy } : null },
      );
    },
    [animateViewTo],
  );

  tickRef.current = (nowMs: number) => {
    rafIdRef.current = null;
    const dtMs =
      lastRafTsRef.current !== null
        ? Math.max(0, nowMs - lastRafTsRef.current)
        : GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS;
    lastRafTsRef.current = nowMs;
    const dtSec = dtMs / 1000;

    let cameraMoving = false;
    const panVel = panVelocityRef.current;
    const panSpeed = Math.hypot(panVel.vx, panVel.vy);
    if (
      !panDragRef.current &&
      panSpeed >= GRAPH_PHYSICS_CONFIG.CAMERA_STOP_SPEED
    ) {
      // Decaimento exponencial analítico (independente da taxa de quadros) para flick suave.
      const k = GRAPH_PHYSICS_CONFIG.CAMERA_PAN_FRICTION;
      const decay = Math.exp(-k * dtSec);
      const factorMs = ((1 - decay) / k) * 1000;
      const curView = viewRef.current;
      const nextVx = panVel.vx * decay;
      const nextVy = panVel.vy * decay;
      const rawPanX = curView.pan.x + panVel.vx * factorMs;
      const rawPanY = curView.pan.y + panVel.vy * factorMs;
      const stopped =
        Math.hypot(nextVx, nextVy) < GRAPH_PHYSICS_CONFIG.CAMERA_STOP_SPEED;
      const nextView: CanvasViewState = {
        zoom: curView.zoom,
        pan: stopped
          ? { x: roundPan(rawPanX), y: roundPan(rawPanY) }
          : { x: rawPanX, y: rawPanY },
      };
      panVelocityRef.current = stopped
        ? { vx: 0, vy: 0 }
        : { vx: nextVx, vy: nextVy };
      viewRef.current = nextView;
      targetViewRef.current = nextView;
      setView(nextView);
      cameraMoving = !stopped;
    } else {
      const curView = viewRef.current;
      const targetView = targetViewRef.current;
      const dz = targetView.zoom - curView.zoom;
      const dx = targetView.pan.x - curView.pan.x;
      const dy = targetView.pan.y - curView.pan.y;
      if (Math.abs(dz) > 0.0005) {
        const tZoom =
          1 - Math.exp(-dtSec * GRAPH_PHYSICS_CONFIG.CAMERA_ZOOM_LERP_RATE);
        const safeCur = Math.max(MIN_ZOOM, curView.zoom);
        const safeTarget = Math.max(MIN_ZOOM, targetView.zoom);
        const nextZoom =
          safeCur * Math.exp(Math.log(safeTarget / safeCur) * tZoom);
        const anchor = zoomAnchorRef.current;
        const tPan =
          1 - Math.exp(-dtSec * GRAPH_PHYSICS_CONFIG.CAMERA_PAN_LERP_RATE);
        const nextPan = anchor
          ? {
              x:
                anchor.x -
                (anchor.x - targetView.pan.x) * (nextZoom / targetView.zoom),
              y:
                anchor.y -
                (anchor.y - targetView.pan.y) * (nextZoom / targetView.zoom),
            }
          : {
              x: curView.pan.x + dx * tPan,
              y: curView.pan.y + dy * tPan,
            };
        const nextView: CanvasViewState = { zoom: nextZoom, pan: nextPan };
        viewRef.current = nextView;
        setView(nextView);
        cameraMoving = true;
      } else if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        const tPan =
          1 - Math.exp(-dtSec * GRAPH_PHYSICS_CONFIG.CAMERA_PAN_LERP_RATE);
        const nextView: CanvasViewState = {
          zoom: targetView.zoom,
          pan: {
            x: curView.pan.x + dx * tPan,
            y: curView.pan.y + dy * tPan,
          },
        };
        viewRef.current = nextView;
        setView(nextView);
        cameraMoving = true;
      } else if (dz !== 0 || dx !== 0 || dy !== 0) {
        zoomAnchorRef.current = null;
        viewRef.current = targetView;
        setView(targetView);
      } else {
        zoomAnchorRef.current = null;
      }
    }

    let physicsSleeping = true;
    const engine = physicsRef.current;
    if (engine && !engine.isSleeping) {
      const res = engine.stepFrame(dtMs);
      physicsSleeping = res.sleeping;
      if (res.changed) {
        const scopeKey = resetKeyRef.current;
        const nextMap: StoredPositionsMap = {
          ...overridesRef.current,
          [scopeKey]: res.committedOverrides,
        };
        overridesRef.current = nextMap;
        if (res.sleeping) {
          setOverridesByScope(nextMap);
          setRenderOverrides(null);
          commitCollidedKeys([]);
          if (pendingPersistRef.current) {
            pendingPersistRef.current = false;
            persistStoredPositions(nextMap);
          }
        } else {
          setRenderOverrides(res.renderOverrides);
          commitCollidedKeys(res.collidedKeys);
        }
      } else if (res.sleeping) {
        setRenderOverrides(null);
        commitCollidedKeys([]);
        if (pendingPersistRef.current) {
          pendingPersistRef.current = false;
          persistStoredPositions(overridesRef.current);
          setOverridesByScope(overridesRef.current);
        }
      }
    }

    if (cameraMoving || !physicsSleeping) {
      scheduleRaf();
    } else {
      lastRafTsRef.current = null;
    }
  };

  useEffect(() => {
    overridesRef.current = overridesByScope;
  }, [overridesByScope]);

  useEffect(() => {
    resetKeyRef.current = resetKey;
  }, [resetKey]);

  useEffect(() => {
    return () => {
      stopRaf();
      if (pendingPersistRef.current) {
        pendingPersistRef.current = false;
        persistStoredPositions(overridesRef.current);
      }
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
      }
    };
  }, [stopRaf]);

  const baseScene = useMemo(
    () =>
      graph
        ? computePositionedGraph(graph, layout, { includeTools: false })
        : null,
    [graph, layout],
  );

  const currentOverrides = hasOwnScope(overridesByScope, resetKey)
    ? (overridesByScope[resetKey] ?? EMPTY_OVERRIDES)
    : EMPTY_OVERRIDES;
  const hasCustomPositions = Object.keys(currentOverrides).length > 0;
  const activeOverrides = renderOverrides ?? currentOverrides;

  useEffect(() => {
    if (!baseScene || !graph) {
      return;
    }
    let engine = physicsRef.current;
    if (!engine) {
      engine = new GraphPhysicsEngine();
      physicsRef.current = engine;
    }
    const latestScope = hasOwnScope(overridesRef.current, resetKey)
      ? (overridesRef.current[resetKey] ?? EMPTY_OVERRIDES)
      : EMPTY_OVERRIDES;
    engine.syncScene(baseScene, latestScope, graph.edges);
  }, [baseScene, graph, resetKey]);

  const scene = useMemo(
    () =>
      baseScene ? applyPositionOverrides(baseScene, activeOverrides) : null,
    [baseScene, activeOverrides],
  );

  const fitToView = useCallback(
    (
      targetScene?: PositionedGraphScene | null,
      options?: { readonly animate?: boolean },
    ) => {
      const activeScene = targetScene ?? scene;
      if (!activeScene) {
        return;
      }
      const nextView = computeFitView(activeScene, canvasRef.current);
      if (options?.animate) {
        animateViewTo(nextView, { anchor: null });
      } else {
        commitViewImmediate(nextView);
      }
    },
    [scene, commitViewImmediate, animateViewTo],
  );

  // Detecta mudança de sessão/layout e cancela interações em andamento.
  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) {
      return;
    }
    if (pendingPersistRef.current) {
      pendingPersistRef.current = false;
      persistStoredPositions(overridesRef.current);
      setOverridesByScope(overridesRef.current);
    }
    prevResetKeyRef.current = resetKey;
    pendingFitRef.current = true;
    stopRaf();
    physicsRef.current = new GraphPhysicsEngine();
    cardDragRef.current = null;
    panDragRef.current = null;
    setRenderOverrides(null);
    setDraggingKey(null);
    setAlignmentGuides([]);
    commitCollidedKeys([]);
    setIsPanning(false);
    clearHover();
    commitViewImmediate(DEFAULT_VIEW);
  }, [resetKey, stopRaf, commitViewImmediate, commitCollidedKeys, clearHover]);

  // Só aplica auto-fit quando o canvas estiver realmente montado (!loading && !isEmpty && scene).
  useEffect(() => {
    if (!pendingFitRef.current || loading || isEmpty || !scene) {
      return;
    }
    const container = canvasRef.current;
    if (!container) {
      return;
    }
    pendingFitRef.current = false;
    if (container.clientWidth > 0 && container.clientHeight > 0) {
      commitViewImmediate(computeFitView(scene, container));
    } else {
      commitViewImmediate(DEFAULT_VIEW);
    }
  }, [loading, isEmpty, scene, commitViewImmediate]);

  // Listener nativo não-passivo para impedir scroll padrão e atualizar zoom/pan atomicamente (StrictMode-safe).
  useEffect(() => {
    const container = canvasRef.current;
    if (!container || loading || isEmpty) {
      return;
    }
    const onWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      panVelocityRef.current = { vx: 0, vy: 0 };
      const scaleFactor =
        event.deltaMode === 1
          ? GRAPH_PHYSICS_CONFIG.WHEEL_LINE_HEIGHT_PX
          : event.deltaMode === 2
            ? GRAPH_PHYSICS_CONFIG.WHEEL_PAGE_HEIGHT_PX
            : 1;
      const normDeltaX = event.deltaX * scaleFactor;
      const normDeltaY = event.deltaY * scaleFactor;
      if (normDeltaX === 0 && normDeltaY === 0) {
        return;
      }
      lastPointerRef.current = {
        clientX: event.clientX,
        clientY: event.clientY,
      };

      // Shift+Wheel ou scroll horizontal de trackpad faz pan suave no canvas.
      if (
        !event.ctrlKey &&
        (event.shiftKey || Math.abs(normDeltaX) > Math.abs(normDeltaY))
      ) {
        const panDx =
          normDeltaX !== 0
            ? normDeltaX * GRAPH_PHYSICS_CONFIG.WHEEL_PAN_MULTIPLIER
            : normDeltaY * GRAPH_PHYSICS_CONFIG.WHEEL_PAN_MULTIPLIER;
        const panDy =
          normDeltaX !== 0
            ? normDeltaY * GRAPH_PHYSICS_CONFIG.WHEEL_PAN_MULTIPLIER
            : 0;
        animateViewTo(
          (base) => ({
            zoom: base.zoom,
            pan: {
              x: roundPan(base.pan.x - panDx),
              y: roundPan(base.pan.y - panDy),
            },
          }),
          { anchor: null },
        );
        return;
      }

      // Aceleração sutil apenas em entalhes rápidos consecutivos; entalhe único permanece exato (1.15x/100px).
      const nowMs = getTimestampMs();
      const absDeltaY = Math.abs(normDeltaY);
      const dir = normDeltaY > 0 ? 1 : -1;
      let boost = 1;
      if (absDeltaY >= GRAPH_PHYSICS_CONFIG.WHEEL_STREAK_MIN_DELTA_PX) {
        const prev = wheelStreakRef.current;
        const nextCount =
          prev.dir === dir &&
          nowMs - prev.lastTs <= GRAPH_PHYSICS_CONFIG.WHEEL_STREAK_WINDOW_MS
            ? prev.count + 1
            : 1;
        wheelStreakRef.current = { dir, count: nextCount, lastTs: nowMs };
        boost = Math.min(
          GRAPH_PHYSICS_CONFIG.WHEEL_STREAK_MAX_BOOST,
          1 + (nextCount - 1) * GRAPH_PHYSICS_CONFIG.WHEEL_STREAK_BOOST_STEP,
        );
      } else {
        wheelStreakRef.current = { dir: 0, count: 0, lastTs: nowMs };
      }

      const factor = Math.exp(
        -normDeltaY * GRAPH_PHYSICS_CONFIG.WHEEL_ZOOM_SENSITIVITY * boost,
      );
      const rect = container.getBoundingClientRect();
      const hasRect = rect.width > 0 && rect.height > 0;
      const mx = hasRect
        ? event.clientX - rect.left
        : container.clientWidth / 2;
      const my = hasRect
        ? event.clientY - rect.top
        : container.clientHeight / 2;

      const base = targetViewRef.current;
      const nextZoom = clampZoom(base.zoom * factor);
      if (nextZoom === base.zoom) {
        return;
      }
      const nextView: CanvasViewState = hasRect
        ? {
            zoom: nextZoom,
            pan: {
              x: roundPan(mx - (mx - base.pan.x) * (nextZoom / base.zoom)),
              y: roundPan(my - (my - base.pan.y) * (nextZoom / base.zoom)),
            },
          }
        : { zoom: nextZoom, pan: base.pan };

      animateViewTo(nextView, { anchor: hasRect ? { x: mx, y: my } : null });
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheel);
    };
  }, [loading, isEmpty, animateViewTo]);

  // Reconcilia hover após o commit do SVG transform (wheel lerp, zoom e pan por teclado).
  useEffect(() => {
    void view.zoom;
    void view.pan.x;
    void view.pan.y;
    if (
      cardDragRef.current ||
      panDragRef.current ||
      isSameHoverState(hoverRef.current, EMPTY_HOVER)
    ) {
      return;
    }
    const pos = lastPointerRef.current;
    if (!pos || typeof document.elementFromPoint !== 'function') {
      return;
    }
    syncHoverFromTarget(document.elementFromPoint(pos.clientX, pos.clientY));
  }, [view, syncHoverFromTarget]);

  const clearSpacePan = useCallback(() => {
    if (spacePanRef.current) {
      spacePanRef.current = false;
      setIsSpacePanning(false);
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (
        event.code !== 'Space' ||
        event.repeat ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !canvasRef.current
      ) {
        return;
      }
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.tagName === 'BUTTON' ||
          active.tagName === 'A' ||
          active.tagName === 'SUMMARY' ||
          (active as HTMLElement).isContentEditable ||
          Boolean(
            active.closest(
              '[role="dialog"], [role="button"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [role="option"], [role="radio"]',
            ),
          ))
      ) {
        return;
      }
      if (
        active &&
        active !== document.body &&
        active !== document.documentElement &&
        !canvasRef.current.contains(active)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      event.preventDefault();
      spacePanRef.current = true;
      setIsSpacePanning(true);
    };
    const handleKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.code === 'Space') {
        clearSpacePan();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearSpacePan);
    return () => {
      clearSpacePan();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearSpacePan);
    };
  }, [clearSpacePan]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearHoverAndPointer();
      }
    };
    window.addEventListener('blur', clearHoverAndPointer);
    document.addEventListener('mouseleave', clearHoverAndPointer);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', clearHoverAndPointer);
      document.removeEventListener('mouseleave', clearHoverAndPointer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [clearHoverAndPointer]);

  useEffect(() => {
    const current = hoverRef.current;
    if (isSameHoverState(current, EMPTY_HOVER)) {
      return;
    }
    if (!scene) {
      clearHover();
      return;
    }
    if (
      current.edgeId !== null &&
      !scene.edges.some((e) => e.id === current.edgeId)
    ) {
      clearHover();
      return;
    }
    if (
      current.toolId !== null &&
      !scene.tools.some((t) => t.tool.id === current.toolId)
    ) {
      clearHover();
      return;
    }
    if (
      current.actorId !== null &&
      !scene.actors.some((a) => a.actor.id === current.actorId)
    ) {
      clearHover();
    }
  }, [scene, clearHover]);

  const handleResetLayout = () => {
    stopRaf();
    pendingPersistRef.current = false;
    setRenderOverrides(null);
    physicsRef.current = new GraphPhysicsEngine();
    const prev = overridesRef.current;
    if (hasOwnScope(prev, resetKey)) {
      const next: StoredPositionsMap = Object.create(null);
      for (const [scope, entry] of Object.entries(prev)) {
        if (scope !== resetKey) {
          next[scope] = entry;
        }
      }
      overridesRef.current = next;
      setOverridesByScope(next);
      persistStoredPositions(next);
    }
    fitToView(baseScene);
  };

  const cleanupWindowDragRef = useRef<(() => void) | null>(null);

  const clearPendingDragListeners = useCallback(() => {
    cleanupWindowDragRef.current?.();
    cleanupWindowDragRef.current = null;
  }, []);

  const resetActiveInteractions = useCallback(() => {
    clearPendingDragListeners();
    cardDragRef.current = null;
    panDragRef.current = null;
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastRafTsRef.current = null;
    if (pendingPersistRef.current) {
      pendingPersistRef.current = false;
      persistStoredPositions(overridesRef.current);
      setOverridesByScope(overridesRef.current);
    }
    stopCameraMomentum();
    clearSpacePan();
    setDraggingKey(null);
    setIsPanning(false);
    setAlignmentGuides([]);
    setRenderOverrides(null);
    clearHover();
    commitCollidedKeys([]);
    physicsRef.current = new GraphPhysicsEngine();
  }, [
    clearPendingDragListeners,
    stopCameraMomentum,
    clearSpacePan,
    clearHover,
    commitCollidedKeys,
  ]);

  useEffect(() => {
    if (loading || isEmpty) {
      resetActiveInteractions();
    }
  }, [loading, isEmpty, resetActiveInteractions]);

  useEffect(
    () => () => clearPendingDragListeners(),
    [clearPendingDragListeners],
  );

  const startCardDrag = (
    event: PointerEvent<SVGGElement>,
    key: string,
    kind: 'actor' | 'tool',
    originX: number,
    originY: number,
  ) => {
    if (event.button !== 0 || spacePanRef.current) {
      return;
    }
    event.stopPropagation();
    stopCameraMomentum();
    targetViewRef.current = viewRef.current;
    if (hoverRef.current.edgeId !== null) {
      clearHover();
    }
    const rect = canvasRef.current?.getBoundingClientRect();
    const hasRect = Boolean(rect && rect.width > 0 && rect.height > 0);
    const sx = hasRect && rect ? event.clientX - rect.left : event.clientX;
    const sy = hasRect && rect ? event.clientY - rect.top : event.clientY;
    const currentView = viewRef.current;
    const wx = (sx - currentView.pan.x) / currentView.zoom;
    const wy = (sy - currentView.pan.y) / currentView.zoom;
    clearPendingDragListeners();
    const clearIfUncaptured = (ev?: globalThis.PointerEvent) => {
      const current = cardDragRef.current;
      if (!current || current.captured) {
        clearPendingDragListeners();
        return;
      }
      if (ev && ev.pointerId !== current.pointerId) {
        return;
      }
      clearPendingDragListeners();
      cardDragRef.current = null;
      setDraggingKey(null);
      setAlignmentGuides([]);
    };
    const onWindowPointerUp = (ev: globalThis.PointerEvent) =>
      clearIfUncaptured(ev);
    const onWindowPointerCancel = (ev: globalThis.PointerEvent) =>
      clearIfUncaptured(ev);
    const onWindowBlur = () => clearIfUncaptured();
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);
    window.addEventListener('blur', onWindowBlur);
    cleanupWindowDragRef.current = () => {
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
      window.removeEventListener('blur', onWindowBlur);
    };
    // Não acionar setPointerCapture no pointerdown para preservar o evento click nativo no Chromium/Electron.
    cardDragRef.current = {
      key,
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX,
      originY,
      dragOffsetX: originX - wx,
      dragOffsetY: originY - wy,
      moved: false,
      captured: false,
      usePhysics: false,
    };
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const isMiddlePan = event.button === 1;
    const isSpacePan = spacePanRef.current && event.button === 0;
    if (!isMiddlePan && !isSpacePan && event.button !== 0) {
      return;
    }
    if (!isMiddlePan && !isSpacePan) {
      const target = event.target as Element | null;
      if (target?.closest('.graph-actor, .graph-tool, .graph-edge')) {
        return;
      }
    } else {
      event.preventDefault();
    }
    stopCameraMomentum();
    targetViewRef.current = viewRef.current;
    clearHover();
    const nowMs = getTimestampMs();
    panDragRef.current = {
      pointerId: event.pointerId,
      buttonMask: isMiddlePan ? 4 : 1,
      isMiddlePan,
      startX: event.clientX,
      startY: event.clientY,
      originX: viewRef.current.pan.x,
      originY: viewRef.current.pan.y,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTs: nowMs,
      emaVx: 0,
      emaVy: 0,
      moved: false,
    };
    setIsPanning(true);
    tryCapturePointer(event.currentTarget, event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    lastPointerRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
    };
    const requiredMask = panDragRef.current?.buttonMask ?? 1;
    if (event.pointerType === 'mouse' && (event.buttons & requiredMask) === 0) {
      if (cardDragRef.current || panDragRef.current) {
        endPointerInteraction(event);
      } else {
        syncHoverFromTarget(event.target);
      }
      return;
    }
    if (!cardDragRef.current && !panDragRef.current) {
      syncHoverFromTarget(event.target);
    }
    const cardDrag = cardDragRef.current;
    if (cardDrag && cardDrag.pointerId === event.pointerId) {
      const dxScreen = event.clientX - cardDrag.startX;
      const dyScreen = event.clientY - cardDrag.startY;
      if (!cardDrag.moved && Math.hypot(dxScreen, dyScreen) < DRAG_THRESHOLD) {
        return;
      }
      if (!cardDrag.captured) {
        cardDrag.captured = true;
        clearPendingDragListeners();
        tryCapturePointer(canvasRef.current, event.pointerId);
      }

      const prev = overridesRef.current;
      const prevScope =
        (hasOwnScope(prev, resetKey) ? prev[resetKey] : undefined) ??
        EMPTY_OVERRIDES;

      let isFirstMove = false;
      if (!cardDrag.moved) {
        isFirstMove = true;
        cardDrag.moved = true;
        const motionEnabled = isInteractiveMotionEnabled();
        cardDrag.usePhysics = motionEnabled;
        if (motionEnabled && baseScene && graph) {
          let engine = physicsRef.current;
          if (!engine) {
            engine = new GraphPhysicsEngine();
            physicsRef.current = engine;
          }
          engine.syncScene(baseScene, prevScope, graph.edges);
          engine.beginDrag(
            cardDrag.key,
            cardDrag.originX,
            cardDrag.originY,
            getTimestampMs(),
          );
        }
      }

      if (draggingKey !== cardDrag.key) {
        setDraggingKey(cardDrag.key);
      }
      const lockedAxis: 'x' | 'y' | null = event.shiftKey
        ? Math.abs(dxScreen) >= Math.abs(dyScreen)
          ? 'y'
          : 'x'
        : null;

      const rect = canvasRef.current?.getBoundingClientRect();
      const hasRect = Boolean(rect && rect.width > 0 && rect.height > 0);
      const sx = hasRect && rect ? event.clientX - rect.left : event.clientX;
      const sy = hasRect && rect ? event.clientY - rect.top : event.clientY;
      const currentView = viewRef.current;
      const wx = (sx - currentView.pan.x) / currentView.zoom;
      const wy = (sy - currentView.pan.y) / currentView.zoom;
      let rawX = wx + cardDrag.dragOffsetX;
      let rawY = wy + cardDrag.dragOffsetY;
      if (lockedAxis === 'y') {
        rawY = cardDrag.originY;
      } else if (lockedAxis === 'x') {
        rawX = cardDrag.originX;
      }

      let nextX = Math.round(rawX * 10) / 10;
      let nextY = Math.round(rawY * 10) / 10;
      let nextGuides: readonly AlignmentGuide[] = [];

      if (snapEnabled && !event.altKey) {
        nextX = lockedAxis === 'x' ? nextX : snapToGrid(rawX);
        nextY = lockedAxis === 'y' ? nextY : snapToGrid(rawY);
      } else if (!event.altKey && baseScene) {
        const currentScene = applyPositionOverrides(baseScene, prevScope);
        const movingBox =
          cardDrag.kind === 'actor'
            ? currentScene.actors.find(
                (a) => actorPositionKey(a.actor.id) === cardDrag.key,
              )
            : currentScene.tools.find(
                (t) => toolPositionKey(t.tool.id) === cardDrag.key,
              );
        if (movingBox) {
          const otherRects = [
            ...currentScene.actors
              .filter((a) => actorPositionKey(a.actor.id) !== cardDrag.key)
              .map((a) => ({
                x: a.x,
                y: a.y,
                width: a.width,
                height: a.height,
              })),
            ...currentScene.tools
              .filter((t) => {
                const tKey = toolPositionKey(t.tool.id);
                if (tKey === cardDrag.key) {
                  return false;
                }
                if (
                  cardDrag.kind === 'actor' &&
                  actorPositionKey(t.tool.agentId) === cardDrag.key
                ) {
                  return false;
                }
                return true;
              })
              .map((t) => ({
                x: t.x,
                y: t.y,
                width: t.width,
                height: t.height,
              })),
          ];
          const snapThreshold = Math.min(10, Math.max(4, 6 / currentView.zoom));
          const snapped = computeAlignmentSnap(
            {
              x: rawX,
              y: rawY,
              width: movingBox.width,
              height: movingBox.height,
            },
            otherRects,
            snapThreshold,
          );
          nextX = lockedAxis === 'x' ? nextX : snapped.x;
          nextY = lockedAxis === 'y' ? nextY : snapped.y;
          nextGuides =
            lockedAxis === 'y'
              ? snapped.guides.filter((g) => g.axis === 'x')
              : lockedAxis === 'x'
                ? snapped.guides.filter((g) => g.axis === 'y')
                : snapped.guides;
        }
      }

      setAlignmentGuides(nextGuides);

      if (cardDrag.usePhysics && physicsRef.current && baseScene) {
        const snapshot = physicsRef.current.moveDrag(
          cardDrag.key,
          nextX,
          nextY,
          getTimestampMs(),
          isFirstMove ? { sampleVelocity: false } : undefined,
        );
        const nextCommittedMap: StoredPositionsMap = {
          ...prev,
          [resetKey]: snapshot.committedOverrides,
        };
        overridesRef.current = nextCommittedMap;
        setRenderOverrides(snapshot.renderOverrides);
        commitCollidedKeys(snapshot.collidedKeys);
        scheduleRaf();
        return;
      }

      let nextScope: GraphPositionOverrides = {
        ...prevScope,
        [cardDrag.key]: { x: nextX, y: nextY },
      };
      let nextCollided: readonly string[] = [];

      if (baseScene) {
        const collision = resolveDragCollisionOverrides(
          baseScene,
          prevScope,
          cardDrag.key,
          { x: nextX, y: nextY },
        );
        nextScope = collision.overrides;
        nextCollided = collision.collidedKeys;
      }

      const next: StoredPositionsMap = {
        ...prev,
        [resetKey]: nextScope,
      };
      overridesRef.current = next;
      setOverridesByScope(next);
      commitCollidedKeys(nextCollided);
      return;
    }

    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
      drag.moved = true;
    }
    const nowMs = getTimestampMs();
    const dtMs = Math.max(1, nowMs - drag.lastTs);
    const maxV = GRAPH_PHYSICS_CONFIG.CAMERA_MAX_FLICK_SPEED;
    const rawVx = Math.max(
      -maxV,
      Math.min(maxV, (event.clientX - drag.lastX) / dtMs),
    );
    const rawVy = Math.max(
      -maxV,
      Math.min(maxV, (event.clientY - drag.lastY) / dtMs),
    );
    const w = GRAPH_PHYSICS_CONFIG.CAMERA_PAN_EMA_WEIGHT;
    drag.emaVx = drag.emaVx * (1 - w) + rawVx * w;
    drag.emaVy = drag.emaVy * (1 - w) + rawVy * w;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.lastTs = nowMs;
    commitViewImmediate((prev) => ({
      zoom: prev.zoom,
      pan: { x: drag.originX + dx, y: drag.originY + dy },
    }));
  };

  const endPointerInteraction = (event: PointerEvent<HTMLDivElement>) => {
    const cardDrag = cardDragRef.current;
    if (cardDrag && cardDrag.pointerId === event.pointerId) {
      clearPendingDragListeners();
      const draggedKey = cardDrag.key;
      const didMove = cardDrag.moved;
      const wasCaptured = cardDrag.captured;
      const usedPhysics = cardDrag.usePhysics;
      cardDragRef.current = null;
      setDraggingKey(null);
      setAlignmentGuides([]);
      if (!usedPhysics) {
        commitCollidedKeys([]);
      }
      if (wasCaptured) {
        tryReleasePointer(event.currentTarget, event.pointerId);
      }
      if (didMove) {
        suppressClickKeyRef.current = draggedKey;
        if (suppressClickTimerRef.current !== null) {
          clearTimeout(suppressClickTimerRef.current);
        }
        suppressClickTimerRef.current = setTimeout(() => {
          suppressClickTimerRef.current = null;
          if (suppressClickKeyRef.current === draggedKey) {
            suppressClickKeyRef.current = null;
          }
        }, 0);
        if (usedPhysics && physicsRef.current) {
          const allowInertia =
            event.type === 'pointerup' && !(snapEnabled && !event.altKey);
          pendingPersistRef.current = true;
          physicsRef.current.endDrag(draggedKey, getTimestampMs(), {
            allowInertia,
          });
          scheduleRaf();
        } else {
          persistStoredPositions(overridesRef.current);
        }
      }
      if (event.type === 'pointerup') {
        if (wasCaptured) {
          syncHoverAtPoint(event.clientX, event.clientY, event.target);
        } else {
          syncHoverFromTarget(event.target);
        }
      } else {
        clearHover();
      }
      return;
    }

    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const didPan = drag.moved;
    const wasMiddlePan = drag.isMiddlePan;
    panDragRef.current = null;
    setIsPanning(false);
    tryReleasePointer(event.currentTarget, event.pointerId);
    if (event.type === 'pointerup') {
      syncHoverAtPoint(event.clientX, event.clientY, event.target);
      if (!didPan) {
        if (!wasMiddlePan) {
          onSelect(null);
        }
      } else if (isInteractiveMotionEnabled()) {
        const nowMs = getTimestampMs();
        const ageMs = nowMs - drag.lastTs;
        const speed = Math.hypot(drag.emaVx, drag.emaVy);
        if (
          ageMs <= GRAPH_PHYSICS_CONFIG.STALE_THROW_MS &&
          speed >= GRAPH_PHYSICS_CONFIG.CAMERA_MIN_FLICK_SPEED
        ) {
          const cap = GRAPH_PHYSICS_CONFIG.CAMERA_MAX_FLICK_SPEED;
          const scale = speed > cap ? cap / speed : 1;
          panVelocityRef.current = {
            vx: drag.emaVx * scale,
            vy: drag.emaVy * scale,
          };
          scheduleRaf();
        }
      }
    } else {
      clearHover();
    }
  };

  const handleCanvasKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      animateViewTo((v) => ({
        ...v,
        pan: { x: v.pan.x + PAN_STEP, y: v.pan.y },
      }));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      animateViewTo((v) => ({
        ...v,
        pan: { x: v.pan.x - PAN_STEP, y: v.pan.y },
      }));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      animateViewTo((v) => ({
        ...v,
        pan: { x: v.pan.x, y: v.pan.y + PAN_STEP },
      }));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      animateViewTo((v) => ({
        ...v,
        pan: { x: v.pan.x, y: v.pan.y - PAN_STEP },
      }));
    } else if (event.key === '0' || event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      fitToView(undefined, { animate: true });
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomAroundCenter(ZOOM_STEP);
    } else if (event.key === '-') {
      event.preventDefault();
      zoomAroundCenter(-ZOOM_STEP);
    }
  };

  const adjacencyByActorId = useMemo(() => {
    const map = new Map<string, Set<string>>();
    if (!graph) {
      return map;
    }
    for (const actor of graph.actors) {
      map.set(actor.id, new Set());
    }
    for (const edge of graph.edges) {
      map.get(edge.fromNodeId)?.add(edge.toNodeId);
      map.get(edge.toNodeId)?.add(edge.fromNodeId);
    }
    return map;
  }, [graph]);

  const draggingActorId = useMemo(() => {
    if (!draggingKey) {
      return null;
    }
    if (draggingKey.startsWith('actor:')) {
      return draggingKey.slice('actor:'.length);
    }
    if (draggingKey.startsWith('tool:')) {
      const toolId = draggingKey.slice('tool:'.length);
      return graph?.tools.find((t) => t.id === toolId)?.agentId ?? null;
    }
    return null;
  }, [draggingKey, graph]);

  const selectedActorId =
    selection?.kind === 'actor'
      ? selection.id
      : selection?.kind === 'tool'
        ? (graph?.tools.find((t) => t.id === selection.id)?.agentId ?? null)
        : null;

  const focusedActorId = draggingActorId ?? hoveredActorId ?? selectedActorId;
  const focusedToolId = draggingKey?.startsWith('tool:')
    ? draggingKey.slice('tool:'.length)
    : (hoveredToolId ?? (selection?.kind === 'tool' ? selection.id : null));
  const focusedEdgeId =
    hoveredEdgeId ?? (selection?.kind === 'edge' ? selection.id : null);
  const hasFocus =
    focusedActorId !== null || focusedEdgeId !== null || focusedToolId !== null;

  const connectedActorIds = useMemo(() => {
    const ids = new Set<string>();
    if (focusedActorId) {
      ids.add(focusedActorId);
      const neighbors = adjacencyByActorId.get(focusedActorId);
      if (neighbors) {
        for (const neighborId of neighbors) {
          ids.add(neighborId);
        }
      }
    }
    if (focusedEdgeId && scene) {
      const targetEdge = scene.edges.find((e) => e.id === focusedEdgeId);
      if (targetEdge) {
        ids.add(targetEdge.fromNodeId);
        ids.add(targetEdge.toNodeId);
      }
    }
    return ids;
  }, [adjacencyByActorId, scene, focusedActorId, focusedEdgeId]);

  // Nunca reordenar <g className="graph-edge"> por hover para nao engolir pointerleave no Chromium/Electron.
  const orderedEdges = useMemo(() => {
    if (!scene) {
      return [];
    }
    return [...scene.edges].sort((a, b) => {
      const aSelected = selection?.kind === 'edge' && selection.id === a.id;
      const bSelected = selection?.kind === 'edge' && selection.id === b.id;
      if (aSelected !== bSelected) {
        return aSelected ? 1 : -1;
      }
      const aPrimary = a.hasDelegation && !a.isReturnFlow ? 1 : 0;
      const bPrimary = b.hasDelegation && !b.isReturnFlow ? 1 : 0;
      return aPrimary - bPrimary;
    });
  }, [scene, selection]);

  const edgeOverlays = useMemo(() => {
    if (!scene) {
      return [];
    }
    return scene.edges
      .filter((edge) => {
        const selected = selection?.kind === 'edge' && selection.id === edge.id;
        const isHighlighted =
          focusedEdgeId === edge.id ||
          (focusedActorId !== null &&
            (edge.fromNodeId === focusedActorId ||
              edge.toNodeId === focusedActorId));
        return connectorMode === 'all' || selected || isHighlighted;
      })
      .sort((a, b) => {
        const aTop =
          (selection?.kind === 'edge' && selection.id === a.id) ||
          hoveredEdgeId === a.id
            ? 1
            : 0;
        const bTop =
          (selection?.kind === 'edge' && selection.id === b.id) ||
          hoveredEdgeId === b.id
            ? 1
            : 0;
        return aTop - bTop;
      });
  }, [
    scene,
    selection,
    connectorMode,
    focusedEdgeId,
    focusedActorId,
    hoveredEdgeId,
  ]);

  const orderedTools = useMemo(() => {
    if (!scene) {
      return [];
    }
    if (!draggingKey) {
      return scene.tools;
    }
    return [...scene.tools].sort((a, b) => {
      const aDrag = toolPositionKey(a.tool.id) === draggingKey ? 1 : 0;
      const bDrag = toolPositionKey(b.tool.id) === draggingKey ? 1 : 0;
      return aDrag - bDrag;
    });
  }, [scene, draggingKey]);

  const orderedActors = useMemo(() => {
    if (!scene) {
      return [];
    }
    if (!draggingKey) {
      return scene.actors;
    }
    return [...scene.actors].sort((a, b) => {
      const aDrag = actorPositionKey(a.actor.id) === draggingKey ? 1 : 0;
      const bDrag = actorPositionKey(b.actor.id) === draggingKey ? 1 : 0;
      return aDrag - bDrag;
    });
  }, [scene, draggingKey]);

  const isLodCompact = view.zoom < GRAPH_PHYSICS_CONFIG.LOD_COMPACT_ZOOM;
  const gridPitch = view.zoom < 0.5 ? GRAPH_GRID_SNAP * 2 : GRAPH_GRID_SNAP;
  const gridStep = gridPitch * view.zoom;
  const dotRadius = Math.max(0.85, Math.min(1.5, 1.2 * view.zoom));
  const dotOpacity = Math.max(0.28, Math.min(0.6, view.zoom * 0.58));

  return (
    <section className="graph-stage" aria-label={t('graph.sectionAria')}>
      {(!isEmpty || loading) && (
        <GraphToolbar
          graph={graph}
          loading={loading}
          layout={layout}
          connectorMode={connectorMode}
          snapEnabled={snapEnabled}
          hasCustomPositions={hasCustomPositions}
          canFit={Boolean(scene)}
          zoom={view.zoom}
          onChangeLayout={onChangeLayout}
          onChangeConnectorMode={setConnectorMode}
          onToggleSnap={() => setSnapEnabled((s) => !s)}
          onResetLayout={handleResetLayout}
          onZoomIn={() => zoomAroundCenter(ZOOM_STEP)}
          onZoomOut={() => zoomAroundCenter(-ZOOM_STEP)}
          onResetZoom={() => animateViewTo(DEFAULT_VIEW, { anchor: null })}
          onFitToView={() => fitToView(undefined, { animate: true })}
          onRefresh={onRefresh}
          onClearSession={onClearSession}
          usageOpen={usageOpen}
          onToggleUsage={onToggleUsage}
        />
      )}

      {graph && graph.incompleteDataReasons.length > 0 && (
        <div className="graph-incomplete-banner" role="note">
          <strong>{t('graph.incompleteData')}</strong>{' '}
          {graph.incompleteDataReasons.join(' ')}
        </div>
      )}

      {loading && (
        <div className="graph-canvas graph-canvas--dimmed" role="status">
          <p className="diagnostics-message loading-message-delayed">
            {t('common.loading')}
          </p>
        </div>
      )}

      {!loading && isEmpty && (
        <div
          className="graph-canvas graph-canvas--dimmed"
          data-testid="graph-empty-canvas"
        >
          <div className="stage-empty-state graph-empty-card">
            <div className="stage-empty-header">
              <ActivityIcon size={16} />
              <h1 className="stage-title">
                {t(
                  onAddFirstProject
                    ? 'graph.noProjectsTitle'
                    : 'graph.emptyTitle',
                )}
              </h1>
            </div>
            <p className="stage-description">
              {t(
                onAddFirstProject
                  ? 'graph.noProjectsDescription'
                  : 'graph.emptyDescription',
              )}
            </p>
            {emptyAction && (
              <div className="graph-empty-actions">
                <button
                  type="button"
                  className="rail-action-btn rail-action-btn--primary"
                  onClick={emptyAction}
                >
                  {t(
                    onAddFirstProject
                      ? 'graph.addProject'
                      : 'graph.openIntegration',
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {!loading && !isEmpty && scene && (
        <div
          ref={canvasRef}
          role="application"
          className={[
            'graph-canvas',
            'graph-canvas--pannable',
            isPanning || draggingKey ? 'graph-canvas--panning' : '',
            isSpacePanning ? 'graph-canvas--space-pan' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          data-testid="graph-active-canvas"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: canvas interativo de pan/zoom por teclado
          tabIndex={0}
          aria-label={t('graph.canvasAria')}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endPointerInteraction}
          onPointerCancel={endPointerInteraction}
          onPointerLeave={clearHoverAndPointer}
          onLostPointerCapture={endPointerInteraction}
          onDoubleClick={(event) => {
            const target = event.target as Element | null;
            if (target?.closest('.graph-actor, .graph-tool, .graph-edge')) {
              return;
            }
            fitToView(undefined, { animate: true });
          }}
          onKeyDown={handleCanvasKeyDown}
        >
          <svg
            className={
              isLodCompact ? 'graph-svg graph-svg--lod-compact' : 'graph-svg'
            }
            width="100%"
            height="100%"
            aria-label={t('graph.svgAria', { layout })}
          >
            <title>{t('graph.svgAria', { layout })}</title>
            <defs>
              <pattern
                id={gridPatternId}
                width={gridStep}
                height={gridStep}
                patternUnits="userSpaceOnUse"
                x={view.pan.x}
                y={view.pan.y}
              >
                <circle
                  cx={gridStep / 2}
                  cy={gridStep / 2}
                  r={dotRadius}
                  className="graph-grid-dot"
                  style={{ opacity: dotOpacity }}
                />
              </pattern>
              <marker
                id={arrowForwardId}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 1.5 L 10 5 L 0 8.5 z"
                  fill="var(--color-accent-solid)"
                />
              </marker>
              <marker
                id={arrowReturnId}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 1.5 L 10 5 L 0 8.5 z"
                  fill="var(--color-border-control)"
                />
              </marker>
              <marker
                id={arrowNeutralId}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 1.5 L 10 5 L 0 8.5 z"
                  fill="var(--color-text-secondary)"
                />
              </marker>
            </defs>

            <rect width="100%" height="100%" fill={`url(#${gridPatternId})`} />

            <g
              transform={`translate(${view.pan.x}, ${view.pan.y}) scale(${view.zoom})`}
            >
              {/* Guias magnéticas de alinhamento estilo Obsidian Canvas */}
              {alignmentGuides.map((guide) =>
                guide.axis === 'x' ? (
                  <line
                    key={`guide:x:${guide.position}`}
                    x1={guide.position}
                    y1={guide.start}
                    x2={guide.position}
                    y2={guide.end}
                    className="graph-alignment-guide"
                  />
                ) : (
                  <line
                    key={`guide:y:${guide.position}`}
                    x1={guide.start}
                    y1={guide.position}
                    x2={guide.end}
                    y2={guide.position}
                    className="graph-alignment-guide"
                  />
                ),
              )}

              {/* Conexões suaves agente -> ferramenta */}
              {scene.tethers.map((tether) => {
                const isFocusedTool = focusedToolId === tether.toolId;
                const isHighlighted =
                  focusedActorId === tether.agentId || isFocusedTool;
                const isDimmed = hasFocus && !isHighlighted;
                const tetherClasses = [
                  'graph-tether',
                  tether.hasFailure
                    ? 'graph-tether--error'
                    : tether.isRunning
                      ? 'graph-tether--active'
                      : '',
                  isHighlighted ? 'graph-tether--highlighted' : '',
                  isFocusedTool ? 'graph-tether--focused' : '',
                  isDimmed ? 'graph-tether--dimmed' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <path
                    key={tether.id}
                    d={tether.d}
                    className={tetherClasses}
                  />
                );
              })}

              {/* Arestas direcionais (mensagens e delegações) */}
              {orderedEdges.map((edge) => {
                const selected =
                  selection?.kind === 'edge' && selection.id === edge.id;
                const isHighlighted =
                  focusedEdgeId === edge.id ||
                  (focusedActorId !== null &&
                    (edge.fromNodeId === focusedActorId ||
                      edge.toNodeId === focusedActorId));

                let visibilityClass = '';
                if (selected) {
                  visibilityClass = 'graph-edge--selected';
                } else if (isHighlighted) {
                  visibilityClass = 'graph-edge--highlighted';
                } else if (connectorMode === 'focus') {
                  visibilityClass =
                    hasFocus || !edge.hasDelegation
                      ? 'graph-edge--faded'
                      : 'graph-edge--quiet';
                } else if (hasFocus) {
                  visibilityClass = 'graph-edge--dimmed';
                } else if (edge.isReturnFlow) {
                  visibilityClass = 'graph-edge--quiet';
                }

                const marker = selected
                  ? `url(#${arrowForwardId})`
                  : edge.isReturnFlow
                    ? `url(#${arrowReturnId})`
                    : edge.hasDelegation || edge.isActive
                      ? `url(#${arrowForwardId})`
                      : `url(#${arrowNeutralId})`;

                const showFullLabel =
                  connectorMode === 'all' || selected || isHighlighted;
                const showCompactCount =
                  !showFullLabel &&
                  connectorMode === 'clean' &&
                  !edge.isReturnFlow &&
                  Boolean(edge.edge && edge.edge.messageCount > 1);

                const selectEdge = () =>
                  onSelect({
                    kind: 'edge',
                    id: edge.id,
                    fromNodeId: edge.fromNodeId,
                    toNodeId: edge.toNodeId,
                  });

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={edge.id}
                    data-hover-edge={edge.id}
                    className={`graph-edge ${visibilityClass}`.trim()}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={t('graph.edgeAria', {
                      label: getEdgeLabelLocale(locale, edge.label),
                      from: edge.fromNodeId,
                      to: edge.toNodeId,
                    })}
                    onClick={selectEdge}
                    onKeyDown={(e) => handleSvgKey(e, selectEdge)}
                    onPointerEnter={() =>
                      setHoverState({
                        actorId: null,
                        toolId: null,
                        edgeId: edge.id,
                      })
                    }
                    onPointerLeave={() => {
                      if (hoverRef.current.edgeId === edge.id) {
                        clearHover();
                      }
                    }}
                  >
                    <path d={edge.d} className="graph-edge-hit" />
                    <path
                      d={edge.d}
                      className={
                        edge.isActive && graph.state === 'active'
                          ? 'graph-edge-path graph-edge-path--active'
                          : edge.isReturnFlow
                            ? 'graph-edge-path graph-edge-path--return'
                            : edge.hasDelegation
                              ? 'graph-edge-path graph-edge-path--delegation'
                              : 'graph-edge-path'
                      }
                      markerEnd={marker}
                    />
                    {showCompactCount && edge.edge && (
                      <>
                        <rect
                          x={edge.labelX - 12}
                          y={edge.labelY - 8}
                          width={24}
                          height={16}
                          rx={8}
                          className="graph-edge-count-bg"
                        />
                        <text
                          x={edge.labelX}
                          y={edge.labelY + 3}
                          textAnchor="middle"
                          className="graph-edge-count-text"
                        >
                          {edge.edge.messageCount}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}

              {/* Overlays de arestas (portas e rótulos completos) fora do <g> interativo com pointer-events: none */}
              <g className="graph-edge-overlays" pointerEvents="none">
                {edgeOverlays.map((edge) => {
                  const selected =
                    selection?.kind === 'edge' && selection.id === edge.id;
                  const isHighlighted =
                    focusedEdgeId === edge.id ||
                    (focusedActorId !== null &&
                      (edge.fromNodeId === focusedActorId ||
                        edge.toNodeId === focusedActorId));
                  const showPorts = selected || isHighlighted;
                  return (
                    <g key={`overlay:${edge.id}`}>
                      {showPorts && (
                        <>
                          <circle
                            cx={edge.sourceAnchor.x}
                            cy={edge.sourceAnchor.y}
                            r={3}
                            className="graph-edge-port"
                          />
                          <circle
                            cx={edge.targetAnchor.x}
                            cy={edge.targetAnchor.y}
                            r={3}
                            className="graph-edge-port"
                          />
                        </>
                      )}
                      <rect
                        x={edge.labelX - 58}
                        y={edge.labelY - 10}
                        width={116}
                        height={18}
                        rx={4}
                        className="graph-edge-label-bg"
                      />
                      <text
                        x={edge.labelX}
                        y={edge.labelY + 2}
                        textAnchor="middle"
                        className="graph-edge-label"
                      >
                        {truncateSvg(
                          getEdgeLabelLocale(locale, edge.label),
                          18,
                        )}
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* Nós auxiliares de ferramentas (pílulas arrastáveis) */}
              {orderedTools.map(({ tool, x, y, width, height }) => {
                const posKey = toolPositionKey(tool.id);
                const selected =
                  selection?.kind === 'tool' && selection.id === tool.id;
                const isDragging = draggingKey === posKey;
                const isSpotlight =
                  hasFocus &&
                  (focusedToolId === tool.id ||
                    connectedActorIds.has(tool.agentId));
                const isDimmed =
                  hasFocus &&
                  !selected &&
                  focusedToolId !== tool.id &&
                  !connectedActorIds.has(tool.agentId);
                const selectTool = () => {
                  if (suppressClickKeyRef.current === posKey) {
                    suppressClickKeyRef.current = null;
                    return;
                  }
                  onSelect({ kind: 'tool', id: tool.id });
                };
                const countLabel =
                  tool.failedCount > 0
                    ? `✕ ×${tool.invocationCount}`
                    : `×${tool.invocationCount}`;

                const toolClasses = [
                  'graph-tool',
                  selected ? 'graph-tool--selected' : '',
                  isDragging ? 'graph-tool--dragging' : '',
                  isSpotlight ? 'graph-tool--spotlight' : '',
                  collidedKeys.has(posKey) ? 'graph-tool--collided' : '',
                  isDimmed ? 'graph-tool--dimmed' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={tool.id}
                    data-hover-tool={tool.id}
                    data-hover-tool-agent={tool.agentId}
                    className={toolClasses}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={t('graph.toolAria', {
                      name: tool.toolName,
                      count: tool.invocationCount,
                      invWord:
                        tool.invocationCount === 1
                          ? t('graph.invSingular')
                          : t('graph.invPlural'),
                      failedPart:
                        tool.failedCount > 0
                          ? `, ${tool.failedCount} ${tool.failedCount === 1 ? t('graph.failSingular') : t('graph.failPlural')}`
                          : '',
                    })}
                    onPointerDown={(e) =>
                      startCardDrag(e, posKey, 'tool', x, y)
                    }
                    onPointerEnter={() =>
                      setHoverState({
                        actorId: tool.agentId,
                        toolId: tool.id,
                        edgeId: null,
                      })
                    }
                    onPointerLeave={() => {
                      if (hoverRef.current.toolId === tool.id) {
                        clearHover();
                      }
                    }}
                    onClick={selectTool}
                    onKeyDown={(e) => handleSvgKey(e, selectTool)}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={width}
                      height={height}
                      rx={height / 2}
                      className={
                        tool.failedCount > 0
                          ? 'graph-tool-rect graph-tool-rect--error'
                          : tool.runningCount > 0
                            ? 'graph-tool-rect graph-tool-rect--active'
                            : 'graph-tool-rect'
                      }
                    />
                    <path
                      d={`M ${x + 12} ${y + 11.5} L ${x + 15.5} ${y + 15} L ${x + 12} ${y + 18.5} M ${x + 16.5} ${y + 18.5} H ${x + 20}`}
                      fill="none"
                      className={
                        tool.failedCount > 0
                          ? 'graph-tool-icon graph-tool-icon--error'
                          : 'graph-tool-icon'
                      }
                    />
                    <text x={x + 24} y={y + 18.5} className="graph-tool-name">
                      {truncateSvg(tool.toolName, 14)}
                    </text>
                    <text
                      x={x + width - 10}
                      y={y + 18.5}
                      textAnchor="end"
                      className={
                        tool.failedCount > 0
                          ? 'graph-tool-count graph-tool-count--error'
                          : 'graph-tool-count'
                      }
                    >
                      {countLabel}
                    </text>
                  </g>
                );
              })}

              {/* Nós centrais de atores (cards estilo Obsidian arrastáveis) */}
              {orderedActors.map(({ actor, x, y, width, height }) => {
                const posKey = actorPositionKey(actor.id);
                const selected =
                  selection?.kind === 'actor' && selection.id === actor.id;
                const isDragging = draggingKey === posKey;
                const isSpotlight = hasFocus && connectedActorIds.has(actor.id);
                const isDimmed =
                  hasFocus && !selected && !connectedActorIds.has(actor.id);
                const selectActor = () => {
                  if (suppressClickKeyRef.current === posKey) {
                    suppressClickKeyRef.current = null;
                    return;
                  }
                  onSelect({ kind: 'actor', id: actor.id });
                };
                const usage = usageByAgent.get(actor.id);
                const usageParams = usage && {
                  tokens: formatTokenCount(usage.totalTokens, locale),
                  pct: formatShare(usage.share, locale),
                };
                const usageText = usageParams
                  ? t('graph.actorUsage', usageParams)
                  : null;
                const costText = usage?.cost
                  ? formatEstimatedCost(usage.cost, locale)
                  : null;
                const symbol = actorStatusSymbol(actor.status, actor.isActive);
                const statusClass =
                  actor.status === 'failed'
                    ? 'graph-actor-status graph-actor-status--error'
                    : actor.isActive || actor.status === 'running'
                      ? 'graph-actor-status graph-actor-status--active'
                      : actor.status === 'completed'
                        ? 'graph-actor-status graph-actor-status--success'
                        : 'graph-actor-status';

                const accentClass = selected
                  ? 'graph-actor-accent graph-actor-accent--selected'
                  : actor.status === 'failed'
                    ? 'graph-actor-accent graph-actor-accent--error'
                    : actor.isActive
                      ? 'graph-actor-accent graph-actor-accent--active'
                      : actor.kind === 'user'
                        ? 'graph-actor-accent graph-actor-accent--user'
                        : '';

                const actorClasses = [
                  'graph-actor',
                  selected ? 'graph-actor--selected' : '',
                  isDragging ? 'graph-actor--dragging' : '',
                  isSpotlight ? 'graph-actor--spotlight' : '',
                  collidedKeys.has(posKey) ? 'graph-actor--collided' : '',
                  isDimmed ? 'graph-actor--dimmed' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={actor.id}
                    data-hover-actor={actor.id}
                    className={actorClasses}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={[
                      `${getActorKindLabel(locale, actor.kind)} ${getActorDisplayLabel(locale, actor.label)}`,
                      usageText,
                      costText,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    onPointerDown={(e) =>
                      startCardDrag(e, posKey, 'actor', x, y)
                    }
                    onPointerEnter={() =>
                      setHoverState({
                        actorId: actor.id,
                        toolId: null,
                        edgeId: null,
                      })
                    }
                    onPointerLeave={() => {
                      if (
                        hoverRef.current.actorId === actor.id &&
                        hoverRef.current.toolId === null
                      ) {
                        clearHover();
                      }
                    }}
                    onClick={selectActor}
                    onKeyDown={(e) => handleSvgKey(e, selectActor)}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={width}
                      height={height}
                      rx={8}
                      className={
                        actor.kind === 'user'
                          ? 'graph-actor-rect graph-actor-rect--user'
                          : actor.status === 'failed'
                            ? 'graph-actor-rect graph-actor-rect--error'
                            : actor.isActive
                              ? 'graph-actor-rect graph-actor-rect--active'
                              : 'graph-actor-rect'
                      }
                    />
                    <path
                      d={`M ${x + 8} ${y + 1} H ${x + width - 8} A 7 7 0 0 1 ${x + width - 1} ${y + 8} V ${y + 25} H ${x + 1} V ${y + 8} A 7 7 0 0 1 ${x + 8} ${y + 1} Z`}
                      className="graph-actor-band"
                    />
                    {accentClass && (
                      <rect
                        x={x + 1}
                        y={y + 8}
                        width={3}
                        height={height - 16}
                        rx={1.5}
                        className={accentClass}
                      />
                    )}
                    <text x={x + 12} y={y + 16.5} className="graph-actor-kind">
                      {getActorKindLabel(locale, actor.kind)}
                      {actor.fidelity === 'inferred'
                        ? ` · ${t('common.inferred')}`
                        : ''}
                    </text>
                    {actor.phase && (
                      <text
                        x={x + width - 10}
                        y={y + 16.5}
                        textAnchor="end"
                        className="graph-actor-phase"
                      >
                        {truncateSvg(
                          getActorPhaseLabel(locale, actor.phase) ??
                            actor.phase,
                          12,
                        )}
                      </text>
                    )}
                    <text
                      x={x + 12}
                      y={y + (usage ? 41 : 47)}
                      className="graph-actor-label"
                    >
                      {truncateSvg(
                        getActorDisplayLabel(locale, actor.label),
                        26,
                      )}
                    </text>
                    <text
                      x={x + 12}
                      y={y + (usage ? 56 : 68)}
                      className={statusClass}
                    >
                      {symbol}{' '}
                      {actor.kind === 'user'
                        ? `${actor.messageSentCount}↑`
                        : `${actor.messageSentCount}↑ ${actor.messageReceivedCount}↓ · ${actor.toolInvocationCount}×`}
                      {actor.failedToolCount > 0
                        ? t('graph.actorErrors', {
                            count: actor.failedToolCount,
                          })
                        : ''}
                    </text>
                    {usage && (
                      <>
                        <text
                          x={x + 12}
                          y={y + 70}
                          className="graph-actor-usage"
                        >
                          {costText
                            ? t('graph.actorUsageShort', usageParams)
                            : usageText}
                        </text>
                        {costText && (
                          <text
                            x={x + width - 10}
                            y={y + 70}
                            textAnchor="end"
                            className="graph-actor-usage"
                          >
                            {costText}
                          </text>
                        )}
                        <rect
                          x={x + 12}
                          y={y + 75}
                          width={width - 22}
                          height={3}
                          rx={1.5}
                          className="graph-actor-usage-track"
                        />
                        <rect
                          x={x + 12}
                          y={y + 75}
                          width={Math.max(3, (width - 22) * usage.share)}
                          height={3}
                          rx={1.5}
                          className="graph-actor-usage-fill"
                          fillOpacity={
                            MIN_USAGE_OPACITY +
                            (1 - MIN_USAGE_OPACITY) * usage.share
                          }
                        />
                      </>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      )}
    </section>
  );
}

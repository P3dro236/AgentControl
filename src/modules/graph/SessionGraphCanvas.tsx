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
import { ActivityIcon } from '../../shared/components/Icons';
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
  readonly onOpenIntegration?: () => void;
}

interface CanvasViewState {
  readonly zoom: number;
  readonly pan: Point2D;
}

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.8;
const ZOOM_STEP = 0.15;
const PAN_STEP = 40;
const FIT_PADDING = 36;
const DRAG_THRESHOLD = 4;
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

function actorKindLabel(kind: 'user' | 'agent' | 'subagent'): string {
  if (kind === 'user') {
    return 'Usuário';
  }
  if (kind === 'subagent') {
    return 'Subagente';
  }
  return 'Agente';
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
  onSelect,
  onChangeLayout,
  onRefresh,
  onClearSession,
  onOpenIntegration,
}: SessionGraphCanvasProps) {
  const [view, setView] = useState<CanvasViewState>(DEFAULT_VIEW);
  const [isPanning, setIsPanning] = useState(false);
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
  const overridesRef = useRef<StoredPositionsMap>(overridesByScope);
  const physicsRef = useRef<GraphPhysicsEngine | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastRafTsRef = useRef<number | null>(null);
  const pendingPersistRef = useRef(false);
  const tickRef = useRef<(nowMs: number) => void>(() => {});
  const panDragRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    readonly originX: number;
    readonly originY: number;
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

  const commitViewImmediate = useCallback(
    (
      nextOrUpdater:
        | CanvasViewState
        | ((prev: CanvasViewState) => CanvasViewState),
    ) => {
      const next =
        typeof nextOrUpdater === 'function'
          ? nextOrUpdater(viewRef.current)
          : nextOrUpdater;
      viewRef.current = next;
      targetViewRef.current = next;
      setView(next);
    },
    [],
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

  tickRef.current = (nowMs: number) => {
    rafIdRef.current = null;
    const dtMs =
      lastRafTsRef.current !== null
        ? Math.max(0, nowMs - lastRafTsRef.current)
        : GRAPH_PHYSICS_CONFIG.FIXED_STEP_MS;
    lastRafTsRef.current = nowMs;

    const curView = viewRef.current;
    const targetView = targetViewRef.current;
    const dz = targetView.zoom - curView.zoom;
    const dx = targetView.pan.x - curView.pan.x;
    const dy = targetView.pan.y - curView.pan.y;
    let cameraMoving = false;
    if (Math.abs(dz) > 0.0005 || Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
      const t =
        1 - Math.exp(-(dtMs / 1000) * GRAPH_PHYSICS_CONFIG.CAMERA_LERP_RATE);
      const nextView: CanvasViewState = {
        zoom: curView.zoom + dz * t,
        pan: {
          x: curView.pan.x + dx * t,
          y: curView.pan.y + dy * t,
        },
      };
      viewRef.current = nextView;
      setView(nextView);
      cameraMoving = true;
    } else if (dz !== 0 || dx !== 0 || dy !== 0) {
      viewRef.current = targetView;
      setView(targetView);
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
    (targetScene?: PositionedGraphScene | null) => {
      const activeScene = targetScene ?? scene;
      if (!activeScene) {
        return;
      }
      commitViewImmediate(computeFitView(activeScene, canvasRef.current));
    },
    [scene, commitViewImmediate],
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
      const normDeltaY =
        event.deltaMode === 1
          ? event.deltaY * GRAPH_PHYSICS_CONFIG.WHEEL_LINE_HEIGHT_PX
          : event.deltaMode === 2
            ? event.deltaY * GRAPH_PHYSICS_CONFIG.WHEEL_PAGE_HEIGHT_PX
            : event.deltaY;
      if (normDeltaY === 0) {
        return;
      }
      const factor = Math.exp(
        -normDeltaY * GRAPH_PHYSICS_CONFIG.WHEEL_ZOOM_SENSITIVITY,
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

      lastPointerRef.current = {
        clientX: event.clientX,
        clientY: event.clientY,
      };
      targetViewRef.current = nextView;
      if (isInteractiveMotionEnabled()) {
        scheduleRaf();
      } else {
        viewRef.current = nextView;
        setView(nextView);
      }
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheel);
    };
  }, [loading, isEmpty, scheduleRaf]);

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
    setDraggingKey(null);
    setIsPanning(false);
    setAlignmentGuides([]);
    setRenderOverrides(null);
    clearHover();
    commitCollidedKeys([]);
    physicsRef.current = new GraphPhysicsEngine();
  }, [clearPendingDragListeners, clearHover, commitCollidedKeys]);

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
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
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
    if (event.button !== 0) {
      return;
    }
    const target = event.target as Element | null;
    if (target?.closest('.graph-actor, .graph-tool, .graph-edge')) {
      return;
    }
    clearHover();
    panDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: viewRef.current.pan.x,
      originY: viewRef.current.pan.y,
      moved: false,
    };
    setIsPanning(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    lastPointerRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
    };
    if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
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
        canvasRef.current?.setPointerCapture?.(event.pointerId);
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
      if (
        wasCaptured &&
        event.currentTarget.hasPointerCapture?.(event.pointerId)
      ) {
        event.currentTarget.releasePointerCapture(event.pointerId);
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
    panDragRef.current = null;
    setIsPanning(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (event.type === 'pointerup') {
      syncHoverAtPoint(event.clientX, event.clientY, event.target);
      if (!didPan) {
        onSelect(null);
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
      commitViewImmediate((v) => ({
        ...v,
        pan: { x: v.pan.x + PAN_STEP, y: v.pan.y },
      }));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      commitViewImmediate((v) => ({
        ...v,
        pan: { x: v.pan.x - PAN_STEP, y: v.pan.y },
      }));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      commitViewImmediate((v) => ({
        ...v,
        pan: { x: v.pan.x, y: v.pan.y + PAN_STEP },
      }));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      commitViewImmediate((v) => ({
        ...v,
        pan: { x: v.pan.x, y: v.pan.y - PAN_STEP },
      }));
    } else if (event.key === '0' || event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      fitToView();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      commitViewImmediate((v) => ({
        ...v,
        zoom: clampZoom(v.zoom + ZOOM_STEP),
      }));
    } else if (event.key === '-') {
      event.preventDefault();
      commitViewImmediate((v) => ({
        ...v,
        zoom: clampZoom(v.zoom - ZOOM_STEP),
      }));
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
  const gridStep = GRAPH_GRID_SNAP * view.zoom;
  const dotRadius = Math.max(0.85, Math.min(1.5, 1.2 * view.zoom));
  const dotOpacity = Math.max(0.28, Math.min(0.6, view.zoom * 0.58));

  return (
    <section
      className="graph-stage"
      aria-label="Fluxograma de execução da sessão"
    >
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
          onZoomIn={() =>
            commitViewImmediate((v) => ({
              ...v,
              zoom: clampZoom(v.zoom + ZOOM_STEP),
            }))
          }
          onZoomOut={() =>
            commitViewImmediate((v) => ({
              ...v,
              zoom: clampZoom(v.zoom - ZOOM_STEP),
            }))
          }
          onResetZoom={() => commitViewImmediate(DEFAULT_VIEW)}
          onFitToView={() => fitToView()}
          onRefresh={onRefresh}
          onClearSession={onClearSession}
        />
      )}

      {graph && graph.incompleteDataReasons.length > 0 && (
        <div className="graph-incomplete-banner" role="note">
          <strong>Dados incompletos:</strong>{' '}
          {graph.incompleteDataReasons.join(' ')}
        </div>
      )}

      {loading && (
        <div className="graph-canvas graph-canvas--dimmed" role="status">
          <p className="diagnostics-message">Carregando…</p>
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
              <h1 className="stage-title">Sem agentes ativos</h1>
            </div>
            <p className="stage-description">
              Nenhuma sessão selecionada. Escolha uma na barra lateral ou
              conecte uma integração.
            </p>
            {onOpenIntegration && (
              <div className="graph-empty-actions">
                <button
                  type="button"
                  className="rail-action-btn rail-action-btn--primary"
                  onClick={onOpenIntegration}
                >
                  Abrir integração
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
          className={
            isPanning || draggingKey
              ? 'graph-canvas graph-canvas--pannable graph-canvas--panning'
              : 'graph-canvas graph-canvas--pannable'
          }
          data-testid="graph-active-canvas"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: canvas interativo de pan/zoom por teclado
          tabIndex={0}
          aria-label="Canvas do fluxograma"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endPointerInteraction}
          onPointerCancel={endPointerInteraction}
          onPointerLeave={clearHoverAndPointer}
          onLostPointerCapture={endPointerInteraction}
          onKeyDown={handleCanvasKeyDown}
        >
          <svg
            className={
              isLodCompact ? 'graph-svg graph-svg--lod-compact' : 'graph-svg'
            }
            width="100%"
            height="100%"
            aria-label={`Fluxograma da sessão no layout ${layout}`}
          >
            <title>{`Fluxograma da sessão no layout ${layout}`}</title>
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
                    aria-label={`Conexão ${edge.label} de ${edge.fromNodeId} para ${edge.toNodeId}`}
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
                        {truncateSvg(edge.label, 18)}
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
                    aria-label={`Ferramenta ${tool.toolName}, ${tool.invocationCount} ${tool.invocationCount === 1 ? 'invocação' : 'invocações'}${tool.failedCount > 0 ? `, ${tool.failedCount} ${tool.failedCount === 1 ? 'falha' : 'falhas'}` : ''}`}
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
                    aria-label={`${actorKindLabel(actor.kind)} ${actor.label}`}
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
                      {actorKindLabel(actor.kind)}
                      {actor.fidelity === 'inferred' ? ' · inferido' : ''}
                    </text>
                    {actor.phase && (
                      <text
                        x={x + width - 10}
                        y={y + 16.5}
                        textAnchor="end"
                        className="graph-actor-phase"
                      >
                        {truncateSvg(actor.phase, 12)}
                      </text>
                    )}
                    <text x={x + 12} y={y + 47} className="graph-actor-label">
                      {truncateSvg(actor.label, 26)}
                    </text>
                    <text x={x + 12} y={y + 68} className={statusClass}>
                      {symbol}{' '}
                      {actor.kind === 'user'
                        ? `${actor.messageSentCount}↑`
                        : `${actor.messageSentCount}↑ ${actor.messageReceivedCount}↓ · ${actor.toolInvocationCount}×`}
                      {actor.failedToolCount > 0
                        ? ` · ${actor.failedToolCount} erro`
                        : ''}
                    </text>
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

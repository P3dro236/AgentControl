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

function clampZoom(value: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 100) / 100;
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
  const [hoveredActorId, setHoveredActorId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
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

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const overridesRef = useRef<StoredPositionsMap>(overridesByScope);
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
    moved: boolean;
    captured: boolean;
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
  const isEmpty = !graph || graph.state === 'empty';

  useEffect(() => {
    overridesRef.current = overridesByScope;
  }, [overridesByScope]);

  useEffect(() => {
    return () => {
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
      }
    };
  }, []);

  const baseScene = useMemo(
    () => (graph ? computePositionedGraph(graph, layout) : null),
    [graph, layout],
  );

  const currentOverrides = hasOwnScope(overridesByScope, resetKey)
    ? (overridesByScope[resetKey] ?? EMPTY_OVERRIDES)
    : EMPTY_OVERRIDES;
  const hasCustomPositions = Object.keys(currentOverrides).length > 0;

  const scene = useMemo(
    () =>
      baseScene ? applyPositionOverrides(baseScene, currentOverrides) : null,
    [baseScene, currentOverrides],
  );

  const fitToView = useCallback(
    (targetScene?: PositionedGraphScene | null) => {
      const activeScene = targetScene ?? scene;
      if (!activeScene) {
        return;
      }
      setView(computeFitView(activeScene, canvasRef.current));
    },
    [scene],
  );

  // Detecta mudança de sessão/layout e cancela interações em andamento.
  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) {
      return;
    }
    prevResetKeyRef.current = resetKey;
    pendingFitRef.current = true;
    cardDragRef.current = null;
    panDragRef.current = null;
    setDraggingKey(null);
    setAlignmentGuides([]);
    setCollidedKeys((curr) => (curr.size === 0 ? curr : new Set()));
    setIsPanning(false);
    setHoveredActorId(null);
    setHoveredEdgeId(null);
    setView(DEFAULT_VIEW);
  }, [resetKey]);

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
      setView(computeFitView(scene, container));
    } else {
      setView(DEFAULT_VIEW);
    }
  }, [loading, isEmpty, scene]);

  // Listener nativo não-passivo para impedir scroll padrão e atualizar zoom/pan atomicamente (StrictMode-safe).
  useEffect(() => {
    const container = canvasRef.current;
    if (!container || loading || isEmpty) {
      return;
    }
    const onWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
      const rect = container.getBoundingClientRect();
      const hasRect = rect.width > 0 && rect.height > 0;
      const mx = hasRect
        ? event.clientX - rect.left
        : container.clientWidth / 2;
      const my = hasRect
        ? event.clientY - rect.top
        : container.clientHeight / 2;

      setView((prev) => {
        const nextZoom = clampZoom(prev.zoom + delta);
        if (nextZoom === prev.zoom) {
          return prev;
        }
        if (!hasRect) {
          return { zoom: nextZoom, pan: prev.pan };
        }
        const scaleRatio = nextZoom / prev.zoom;
        return {
          zoom: nextZoom,
          pan: {
            x: Math.round(mx - (mx - prev.pan.x) * scaleRatio),
            y: Math.round(my - (my - prev.pan.y) * scaleRatio),
          },
        };
      });
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [loading, isEmpty]);

  const handleResetLayout = () => {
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
    // Não acionar setPointerCapture no pointerdown para preservar o evento click nativo no Chromium/Electron.
    cardDragRef.current = {
      key,
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX,
      originY,
      moved: false,
      captured: false,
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
    panDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.pan.x,
      originY: view.pan.y,
      moved: false,
    };
    setIsPanning(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const cardDrag = cardDragRef.current;
    if (cardDrag && cardDrag.pointerId === event.pointerId) {
      let dxScreen = event.clientX - cardDrag.startX;
      let dyScreen = event.clientY - cardDrag.startY;
      if (!cardDrag.moved && Math.hypot(dxScreen, dyScreen) < DRAG_THRESHOLD) {
        return;
      }
      if (!cardDrag.captured) {
        cardDrag.captured = true;
        canvasRef.current?.setPointerCapture?.(event.pointerId);
      }
      cardDrag.moved = true;
      if (draggingKey !== cardDrag.key) {
        setDraggingKey(cardDrag.key);
      }
      const lockedAxis: 'x' | 'y' | null = event.shiftKey
        ? Math.abs(dxScreen) >= Math.abs(dyScreen)
          ? 'y'
          : 'x'
        : null;
      if (lockedAxis === 'y') {
        dyScreen = 0;
      } else if (lockedAxis === 'x') {
        dxScreen = 0;
      }
      const rawX = cardDrag.originX + dxScreen / view.zoom;
      const rawY = cardDrag.originY + dyScreen / view.zoom;

      const prev = overridesRef.current;
      const prevScope =
        (hasOwnScope(prev, resetKey) ? prev[resetKey] : undefined) ??
        EMPTY_OVERRIDES;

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
          const snapThreshold = Math.min(10, Math.max(4, 6 / view.zoom));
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
      setAlignmentGuides(nextGuides);
      setCollidedKeys((curr) => {
        if (
          curr.size === nextCollided.length &&
          nextCollided.every((k) => curr.has(k))
        ) {
          return curr;
        }
        return new Set(nextCollided);
      });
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
    setView((prev) => ({
      zoom: prev.zoom,
      pan: { x: drag.originX + dx, y: drag.originY + dy },
    }));
  };

  const endPointerInteraction = (event: PointerEvent<HTMLDivElement>) => {
    const cardDrag = cardDragRef.current;
    if (cardDrag && cardDrag.pointerId === event.pointerId) {
      const draggedKey = cardDrag.key;
      const didMove = cardDrag.moved;
      const wasCaptured = cardDrag.captured;
      cardDragRef.current = null;
      setDraggingKey(null);
      setAlignmentGuides([]);
      setCollidedKeys((curr) => (curr.size === 0 ? curr : new Set()));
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
        persistStoredPositions(overridesRef.current);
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
    if (!didPan && event.type === 'pointerup') {
      onSelect(null);
    }
  };

  const handleCanvasKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setView((v) => ({ ...v, pan: { x: v.pan.x + PAN_STEP, y: v.pan.y } }));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setView((v) => ({ ...v, pan: { x: v.pan.x - PAN_STEP, y: v.pan.y } }));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setView((v) => ({ ...v, pan: { x: v.pan.x, y: v.pan.y + PAN_STEP } }));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setView((v) => ({ ...v, pan: { x: v.pan.x, y: v.pan.y - PAN_STEP } }));
    } else if (event.key === '0' || event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      fitToView();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setView((v) => ({ ...v, zoom: clampZoom(v.zoom + ZOOM_STEP) }));
    } else if (event.key === '-') {
      event.preventDefault();
      setView((v) => ({ ...v, zoom: clampZoom(v.zoom - ZOOM_STEP) }));
    }
  };

  const focusedActorId =
    hoveredActorId ??
    (selection?.kind === 'actor'
      ? selection.id
      : selection?.kind === 'tool'
        ? (graph?.tools.find((t) => t.id === selection.id)?.agentId ?? null)
        : null);
  const focusedEdgeId =
    hoveredEdgeId ?? (selection?.kind === 'edge' ? selection.id : null);
  const hasFocus = focusedActorId !== null || focusedEdgeId !== null;

  const connectedActorIds = useMemo(() => {
    const ids = new Set<string>();
    if (!scene) {
      return ids;
    }
    if (focusedActorId) {
      ids.add(focusedActorId);
      for (const edge of scene.edges) {
        if (edge.fromNodeId === focusedActorId) {
          ids.add(edge.toNodeId);
        }
        if (edge.toNodeId === focusedActorId) {
          ids.add(edge.fromNodeId);
        }
      }
    }
    if (focusedEdgeId) {
      const targetEdge = scene.edges.find((e) => e.id === focusedEdgeId);
      if (targetEdge) {
        ids.add(targetEdge.fromNodeId);
        ids.add(targetEdge.toNodeId);
      }
    }
    return ids;
  }, [scene, focusedActorId, focusedEdgeId]);

  const orderedEdges = useMemo(() => {
    if (!scene) {
      return [];
    }
    return [...scene.edges].sort((a, b) => {
      const aSelected =
        (selection?.kind === 'edge' && selection.id === a.id) ||
        hoveredEdgeId === a.id;
      const bSelected =
        (selection?.kind === 'edge' && selection.id === b.id) ||
        hoveredEdgeId === b.id;
      if (aSelected !== bSelected) {
        return aSelected ? 1 : -1;
      }
      const aConnected =
        focusedActorId !== null &&
        (a.fromNodeId === focusedActorId || a.toNodeId === focusedActorId);
      const bConnected =
        focusedActorId !== null &&
        (b.fromNodeId === focusedActorId || b.toNodeId === focusedActorId);
      if (aConnected !== bConnected) {
        return aConnected ? 1 : -1;
      }
      return 0;
    });
  }, [scene, selection, hoveredEdgeId, focusedActorId]);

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
            setView((v) => ({ ...v, zoom: clampZoom(v.zoom + ZOOM_STEP) }))
          }
          onZoomOut={() =>
            setView((v) => ({ ...v, zoom: clampZoom(v.zoom - ZOOM_STEP) }))
          }
          onResetZoom={() => setView(DEFAULT_VIEW)}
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
          onKeyDown={handleCanvasKeyDown}
        >
          <svg
            className="graph-svg"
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
                const isHighlighted = focusedActorId === tether.agentId;
                const isDimmed = hasFocus && !isHighlighted;
                const tetherClasses = [
                  'graph-tether',
                  tether.hasFailure
                    ? 'graph-tether--error'
                    : tether.isRunning
                      ? 'graph-tether--active'
                      : '',
                  isHighlighted ? 'graph-tether--highlighted' : '',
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
                const showPorts = selected || isHighlighted;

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
                    className={`graph-edge ${visibilityClass}`.trim()}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={`Conexão ${edge.label} de ${edge.fromNodeId} para ${edge.toNodeId}`}
                    onClick={selectEdge}
                    onKeyDown={(e) => handleSvgKey(e, selectEdge)}
                    onPointerEnter={() => setHoveredEdgeId(edge.id)}
                    onPointerLeave={() =>
                      setHoveredEdgeId((prev) =>
                        prev === edge.id ? null : prev,
                      )
                    }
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
                    {showFullLabel && (
                      <>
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
                      </>
                    )}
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

              {/* Nós auxiliares de ferramentas (pílulas arrastáveis) */}
              {orderedTools.map(({ tool, x, y, width, height }) => {
                const posKey = toolPositionKey(tool.id);
                const selected =
                  selection?.kind === 'tool' && selection.id === tool.id;
                const isDragging = draggingKey === posKey;
                const isDimmed =
                  hasFocus && !selected && !connectedActorIds.has(tool.agentId);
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
                  collidedKeys.has(posKey) ? 'graph-tool--collided' : '',
                  isDimmed ? 'graph-tool--dimmed' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={tool.id}
                    className={toolClasses}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={`Ferramenta ${tool.toolName}, ${tool.invocationCount} ${tool.invocationCount === 1 ? 'invocação' : 'invocações'}${tool.failedCount > 0 ? `, ${tool.failedCount} ${tool.failedCount === 1 ? 'falha' : 'falhas'}` : ''}`}
                    onPointerDown={(e) =>
                      startCardDrag(e, posKey, 'tool', x, y)
                    }
                    onPointerEnter={() => setHoveredActorId(tool.agentId)}
                    onPointerLeave={() =>
                      setHoveredActorId((prev) =>
                        prev === tool.agentId ? null : prev,
                      )
                    }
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
                  collidedKeys.has(posKey) ? 'graph-actor--collided' : '',
                  isDimmed ? 'graph-actor--dimmed' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={actor.id}
                    className={actorClasses}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={`${actorKindLabel(actor.kind)} ${actor.label}`}
                    onPointerDown={(e) =>
                      startCardDrag(e, posKey, 'actor', x, y)
                    }
                    onPointerEnter={() => setHoveredActorId(actor.id)}
                    onPointerLeave={() =>
                      setHoveredActorId((prev) =>
                        prev === actor.id ? null : prev,
                      )
                    }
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

import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from 'react';
import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import {
  ActivityIcon,
  FitViewIcon,
  GitBranchIcon,
} from '../../shared/components/Icons';
import type {
  GraphActorNode,
  GraphLayoutId,
  SessionGraphModel,
} from '../../shared/ipc/contracts';
import { computePositionedGraph } from './graph-layouts';

export type GraphSelection =
  | { readonly kind: 'actor'; readonly id: string }
  | { readonly kind: 'tool'; readonly id: string }
  | {
      readonly kind: 'edge';
      readonly id: string;
      readonly fromNodeId: string;
      readonly toNodeId: string;
      readonly messageId?: string;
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

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.8;
const ZOOM_STEP = 0.15;
const PAN_STEP = 40;
const FIT_PADDING = 28;

function clampZoom(value: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

function statusLabel(state: SessionGraphModel['state']): string {
  if (state === 'active') {
    return 'Em execução';
  }
  if (state === 'failed') {
    return 'Falhou';
  }
  if (state === 'completed') {
    return 'Concluída';
  }
  return 'Sem sessão';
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
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ readonly x: number; readonly y: number }>({
    x: 0,
    y: 0,
  });
  const [isPanning, setIsPanning] = useState(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const panDragRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    readonly originX: number;
    readonly originY: number;
  } | null>(null);

  const gridPatternId = useId();

  const scene = useMemo(
    () => (graph ? computePositionedGraph(graph, layout) : null),
    [graph, layout],
  );

  const sessionId = graph?.session?.id ?? null;
  const resetKey = `${sessionId ?? ''}:${layout}`;
  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [resetKey]);

  const fitToView = useCallback(() => {
    if (!scene) {
      return;
    }
    const container = canvasRef.current;
    const viewportW = container?.clientWidth ?? 0;
    const viewportH = container?.clientHeight ?? 0;
    if (viewportW <= 0 || viewportH <= 0) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }

    const boxes = [...scene.actors, ...scene.tools];
    let minX = 0;
    let minY = 0;
    let maxX = scene.width;
    let maxY = scene.height;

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

    setZoom(nextZoom);
    setPan({ x: nextX, y: nextY });
  }, [scene]);

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && !event.metaKey) {
      return;
    }
    event.preventDefault();
    const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    setZoom((z) => clampZoom(z + delta));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target as Element | null;
    if (
      target?.closest(
        '.graph-actor, .graph-tool, .graph-edge, .graph-pan-controls',
      )
    ) {
      return;
    }
    panDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    setIsPanning(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    setPan({
      x: drag.originX + (event.clientX - drag.startX),
      y: drag.originY + (event.clientY - drag.startY),
    });
  };

  const endPan = (event: PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    panDragRef.current = null;
    setIsPanning(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleCanvasKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setPan((p) => ({ x: p.x + PAN_STEP, y: p.y }));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setPan((p) => ({ x: p.x - PAN_STEP, y: p.y }));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setPan((p) => ({ x: p.x, y: p.y + PAN_STEP }));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setPan((p) => ({ x: p.x, y: p.y - PAN_STEP }));
    } else if (event.key === '0' || event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      fitToView();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setZoom((z) => clampZoom(z + ZOOM_STEP));
    } else if (event.key === '-') {
      event.preventDefault();
      setZoom((z) => clampZoom(z - ZOOM_STEP));
    }
  };

  const isEmpty = !graph || graph.state === 'empty';
  const gridStep = 24 * zoom;

  return (
    <section
      className="graph-stage"
      aria-label="Fluxograma de execução da sessão"
    >
      <div className="graph-toolbar">
        <div className="graph-toolbar-left">
          <GitBranchIcon size={14} />
          {graph?.session ? (
            <>
              <span className="graph-session-name">
                {graph.session.title ?? graph.session.id}
              </span>
              <span
                className={
                  graph.state === 'active'
                    ? 'graph-badge graph-badge--active tabular'
                    : graph.state === 'failed'
                      ? 'graph-badge graph-badge--error tabular'
                      : 'graph-badge tabular'
                }
              >
                {statusLabel(graph.state)}
              </span>
              {graph.session.observedLate && (
                <span className="late-badge">Observada tardiamente</span>
              )}
              {onClearSession && (
                <button
                  type="button"
                  className="rail-link-btn graph-clear-btn"
                  onClick={onClearSession}
                >
                  Limpar seleção
                </button>
              )}
            </>
          ) : (
            <span className="graph-session-name graph-session-name--muted">
              Canvas de monitoramento
            </span>
          )}
        </div>

        <div className="graph-toolbar-right">
          <fieldset
            className="layout-switcher"
            aria-label="Layout do fluxograma"
          >
            {GRAPH_LAYOUT_SPECS.map((spec) => (
              <button
                key={spec.id}
                type="button"
                aria-pressed={layout === spec.id}
                className={
                  layout === spec.id
                    ? 'layout-btn layout-btn--active'
                    : 'layout-btn'
                }
                title={spec.bestFor}
                onClick={() => onChangeLayout(spec.id)}
              >
                {spec.shortLabel}
              </button>
            ))}
          </fieldset>

          <div className="zoom-controls">
            <button
              type="button"
              className="rail-action-btn graph-tool-btn"
              aria-label="Diminuir zoom"
              onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
            >
              −
            </button>
            <button
              type="button"
              className="rail-action-btn graph-tool-btn graph-zoom-pct-btn tabular"
              aria-label="Resetar zoom para 100%"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="rail-action-btn graph-tool-btn"
              aria-label="Aumentar zoom"
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
            >
              +
            </button>
            <button
              type="button"
              className="rail-action-btn graph-tool-btn graph-fit-btn"
              aria-label="Ajustar grafo à tela"
              onClick={fitToView}
              disabled={!scene}
            >
              <FitViewIcon size={13} />
              <span>Ajustar</span>
            </button>
          </div>

          <button
            type="button"
            className="rail-action-btn graph-tool-btn"
            onClick={onRefresh}
            disabled={loading}
          >
            Atualizar
          </button>
        </div>
      </div>

      {graph && graph.incompleteDataReasons.length > 0 && (
        <div className="graph-incomplete-banner" role="note">
          <strong>Dados incompletos:</strong>{' '}
          {graph.incompleteDataReasons.join(' ')}
        </div>
      )}

      {loading && (
        <div className="graph-canvas graph-canvas--dimmed" role="status">
          <p className="diagnostics-message">
            Projetando fluxograma da sessão…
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
                  className="rail-primary-btn"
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
            isPanning
              ? 'graph-canvas graph-canvas--pannable graph-canvas--panning'
              : 'graph-canvas graph-canvas--pannable'
          }
          data-testid="graph-active-canvas"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: canvas interativo de pan/zoom por teclado
          tabIndex={0}
          aria-label="Área interativa do fluxograma. Arraste para mover ou use as setas; pressione 0 para ajustar."
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endPan}
          onPointerCancel={endPan}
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
                x={pan.x}
                y={pan.y}
              >
                <path
                  d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`}
                  fill="none"
                  className="graph-grid-line"
                />
              </pattern>
              <marker
                id="arrow-forward"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 1.5 L 10 5 L 0 8.5 z"
                  fill="var(--color-accent-solid)"
                />
              </marker>
              <marker
                id="arrow-return"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 1.5 L 10 5 L 0 8.5 z"
                  fill="var(--color-text-muted)"
                />
              </marker>
              <marker
                id="arrow-neutral"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 1.5 L 10 5 L 0 8.5 z"
                  fill="var(--color-text-secondary)"
                />
              </marker>
            </defs>

            <rect width="100%" height="100%" fill={`url(#${gridPatternId})`} />

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Linhas de vida no layout de raias */}
              {scene.lifelines.map((line) => (
                <line
                  key={`life:${line.actorId}`}
                  x1={line.x}
                  y1={line.y1}
                  x2={line.x}
                  y2={line.y2}
                  className="graph-lifeline"
                />
              ))}

              {/* Conexões auxiliares agente -> ferramenta */}
              {scene.tethers.map((tether) => (
                <line
                  key={tether.id}
                  x1={tether.x1}
                  y1={tether.y1}
                  x2={tether.x2}
                  y2={tether.y2}
                  className={
                    tether.hasFailure
                      ? 'graph-tether graph-tether--error'
                      : tether.isRunning
                        ? 'graph-tether graph-tether--active'
                        : 'graph-tether'
                  }
                />
              ))}

              {/* Arestas direcionais (mensagens e delegações) */}
              {scene.edges.map((edge) => {
                const selected =
                  selection?.kind === 'edge' && selection.id === edge.id;
                const marker = edge.isReturnFlow
                  ? 'url(#arrow-return)'
                  : edge.hasDelegation || edge.isActive
                    ? 'url(#arrow-forward)'
                    : 'url(#arrow-neutral)';
                const selectEdge = () =>
                  onSelect({
                    kind: 'edge',
                    id: edge.id,
                    fromNodeId: edge.fromNodeId,
                    toNodeId: edge.toNodeId,
                    ...(edge.message ? { messageId: edge.message.id } : {}),
                  });

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={edge.id}
                    className={
                      selected
                        ? 'graph-edge graph-edge--selected'
                        : 'graph-edge'
                    }
                    role="button"
                    tabIndex={0}
                    aria-label={`Conexão ${edge.label} de ${edge.fromNodeId} para ${edge.toNodeId}`}
                    onClick={selectEdge}
                    onKeyDown={(e) => handleSvgKey(e, selectEdge)}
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
                    <rect
                      x={edge.labelX - 46}
                      y={edge.labelY - 10}
                      width={92}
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

              {/* Nós auxiliares de ferramentas (pílulas compactas) */}
              {scene.tools.map(({ tool, x, y, width, height }) => {
                const selected =
                  selection?.kind === 'tool' && selection.id === tool.id;
                const selectTool = () =>
                  onSelect({ kind: 'tool', id: tool.id });
                const countLabel =
                  tool.failedCount > 0
                    ? `✕ ×${tool.invocationCount}`
                    : `×${tool.invocationCount}`;

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={tool.id}
                    className={
                      selected
                        ? 'graph-tool graph-tool--selected'
                        : 'graph-tool'
                    }
                    role="button"
                    tabIndex={0}
                    aria-label={`Ferramenta ${tool.toolName}, ${tool.invocationCount} ${tool.invocationCount === 1 ? 'invocação' : 'invocações'}${tool.failedCount > 0 ? `, ${tool.failedCount} ${tool.failedCount === 1 ? 'falha' : 'falhas'}` : ''}`}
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
                      {truncateSvg(tool.toolName, 13)}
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

              {/* Nós centrais de atores (usuário, agente, subagente) */}
              {scene.actors.map(({ actor, x, y, width, height }) => {
                const selected =
                  selection?.kind === 'actor' && selection.id === actor.id;
                const selectActor = () =>
                  onSelect({ kind: 'actor', id: actor.id });
                const symbol = actorStatusSymbol(actor.status, actor.isActive);
                const statusClass =
                  actor.status === 'failed'
                    ? 'graph-actor-status graph-actor-status--error'
                    : actor.isActive || actor.status === 'running'
                      ? 'graph-actor-status graph-actor-status--active'
                      : actor.status === 'completed'
                        ? 'graph-actor-status graph-actor-status--success'
                        : 'graph-actor-status';

                return (
                  // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                  <g
                    key={actor.id}
                    className={
                      selected
                        ? 'graph-actor graph-actor--selected'
                        : 'graph-actor'
                    }
                    role="button"
                    tabIndex={0}
                    aria-label={`${actorKindLabel(actor.kind)} ${actor.label}`}
                    onClick={selectActor}
                    onKeyDown={(e) => handleSvgKey(e, selectActor)}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={width}
                      height={height}
                      rx={6}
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
                    <rect
                      x={x + 1}
                      y={y + 1}
                      width={width - 2}
                      height={22}
                      rx={5}
                      className="graph-actor-band"
                    />
                    <line
                      x1={x}
                      y1={y + 23}
                      x2={x + width}
                      y2={y + 23}
                      className="graph-actor-divider"
                    />
                    <text x={x + 10} y={y + 15.5} className="graph-actor-kind">
                      {actorKindLabel(actor.kind)}
                      {actor.fidelity === 'inferred' ? ' · inferido' : ''}
                    </text>
                    {actor.phase && (
                      <text
                        x={x + width - 10}
                        y={y + 15.5}
                        textAnchor="end"
                        className="graph-actor-phase"
                      >
                        {truncateSvg(actor.phase, 12)}
                      </text>
                    )}
                    <text x={x + 10} y={y + 42} className="graph-actor-label">
                      {truncateSvg(actor.label, 24)}
                    </text>
                    <text x={x + 10} y={y + 60} className={statusClass}>
                      {symbol}{' '}
                      {actor.kind === 'user'
                        ? `${actor.messageSentCount} enviadas`
                        : `${actor.messageSentCount}↑ ${actor.messageReceivedCount}↓ · ${actor.toolInvocationCount} ${actor.toolInvocationCount === 1 ? 'ferramenta' : 'ferramentas'}`}
                      {actor.failedToolCount > 0
                        ? ` (${actor.failedToolCount} ${actor.failedToolCount === 1 ? 'falha' : 'falhas'})`
                        : ''}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
          <fieldset
            className="graph-pan-controls"
            aria-label="Controles de navegação do canvas"
          >
            <button
              type="button"
              className="rail-action-btn graph-tool-btn graph-pan-btn"
              aria-label="Mover canvas para a esquerda"
              onClick={() => setPan((p) => ({ x: p.x + PAN_STEP, y: p.y }))}
            >
              ←
            </button>
            <button
              type="button"
              className="rail-action-btn graph-tool-btn graph-pan-btn"
              aria-label="Mover canvas para cima"
              onClick={() => setPan((p) => ({ x: p.x, y: p.y + PAN_STEP }))}
            >
              ↑
            </button>
            <button
              type="button"
              className="rail-action-btn graph-tool-btn graph-pan-btn"
              aria-label="Mover canvas para baixo"
              onClick={() => setPan((p) => ({ x: p.x, y: p.y - PAN_STEP }))}
            >
              ↓
            </button>
            <button
              type="button"
              className="rail-action-btn graph-tool-btn graph-pan-btn"
              aria-label="Mover canvas para a direita"
              onClick={() => setPan((p) => ({ x: p.x - PAN_STEP, y: p.y }))}
            >
              →
            </button>
          </fieldset>
        </div>
      )}
    </section>
  );
}

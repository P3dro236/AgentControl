import { type KeyboardEvent, useMemo, useState } from 'react';
import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import { ActivityIcon, GitBranchIcon } from '../../shared/components/Icons';
import type {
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
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.6;
const ZOOM_STEP = 0.15;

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
}: SessionGraphCanvasProps) {
  const [zoom, setZoom] = useState(1);

  const scene = useMemo(
    () => (graph ? computePositionedGraph(graph, layout) : null),
    [graph, layout],
  );

  const isEmpty = !graph || graph.state === 'empty';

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
                    ? 'phase-tag tabular'
                    : graph.state === 'failed'
                      ? 'graph-badge graph-badge--error tabular'
                      : 'integration-status-tag tabular'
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
                  Estado vazio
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
              className="rail-action-btn"
              aria-label="Diminuir zoom"
              onClick={() =>
                setZoom((z) =>
                  Math.max(MIN_ZOOM, Math.round((z - ZOOM_STEP) * 100) / 100),
                )
              }
            >
              −
            </button>
            <button
              type="button"
              className="rail-action-btn tabular"
              aria-label="Ajustar zoom para 100%"
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="rail-action-btn"
              aria-label="Aumentar zoom"
              onClick={() =>
                setZoom((z) =>
                  Math.min(MAX_ZOOM, Math.round((z + ZOOM_STEP) * 100) / 100),
                )
              }
            >
              +
            </button>
          </div>

          <button
            type="button"
            className="rail-action-btn"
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
            Projetando fluxograma da sessão...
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
              <span className="stage-indicator" aria-hidden="true" />
              <ActivityIcon size={16} />
              <h1 className="stage-title">Sem agentes ativos</h1>
            </div>
            <p className="stage-description">
              Nenhuma execução selecionada no canvas. Selecione uma sessão no
              histórico lateral (sem replay animado) ou sincronize uma captura
              do Antigravity na aba Integração e Eventos.
            </p>
          </div>
        </div>
      )}

      {!loading && !isEmpty && scene && (
        <div className="graph-canvas" data-testid="graph-active-canvas">
          <svg
            className="graph-svg"
            width={Math.round(scene.width * zoom)}
            height={Math.round(scene.height * zoom)}
            viewBox={`0 0 ${scene.width} ${scene.height}`}
            aria-label={`Fluxograma da sessão no layout ${layout}`}
          >
            <title>{`Fluxograma da sessão no layout ${layout}`}</title>
            <defs>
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
                  fill="var(--color-terracotta)"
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
                  fill="var(--color-mineral-gray)"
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
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--color-paper)" />
              </marker>
            </defs>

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
                    selected ? 'graph-edge graph-edge--selected' : 'graph-edge'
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
                    rx={3}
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

            {/* Nós auxiliares de ferramentas */}
            {scene.tools.map(({ tool, x, y, width, height }) => {
              const selected =
                selection?.kind === 'tool' && selection.id === tool.id;
              const selectTool = () => onSelect({ kind: 'tool', id: tool.id });
              const countLabel =
                tool.failedCount > 0
                  ? `×${tool.invocationCount} !`
                  : `×${tool.invocationCount}`;

              return (
                // biome-ignore lint/a11y/useSemanticElements: elemento SVG <g> atua como botão acessível dentro do canvas vetorial
                <g
                  key={tool.id}
                  className={
                    selected ? 'graph-tool graph-tool--selected' : 'graph-tool'
                  }
                  role="button"
                  tabIndex={0}
                  aria-label={`Ferramenta ${tool.toolName}, ${tool.invocationCount} invocações`}
                  onClick={selectTool}
                  onKeyDown={(e) => handleSvgKey(e, selectTool)}
                >
                  <rect
                    x={x}
                    y={y}
                    width={width}
                    height={height}
                    rx={4}
                    className={
                      tool.failedCount > 0
                        ? 'graph-tool-rect graph-tool-rect--error'
                        : tool.runningCount > 0
                          ? 'graph-tool-rect graph-tool-rect--active'
                          : 'graph-tool-rect'
                    }
                  />
                  <text x={x + 10} y={y + 19} className="graph-tool-name">
                    {truncateSvg(tool.toolName, 16)}
                  </text>
                  <text
                    x={x + width - 8}
                    y={y + 19}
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
                    rx={4}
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
                  <circle
                    cx={x + 14}
                    cy={y + 18}
                    r={3.5}
                    className={
                      actor.status === 'failed' || actor.isActive
                        ? 'graph-dot graph-dot--accent'
                        : 'graph-dot'
                    }
                  />
                  <text x={x + 24} y={y + 21} className="graph-actor-kind">
                    {actorKindLabel(actor.kind)}
                    {actor.fidelity === 'inferred' ? ' · inferido' : ''}
                  </text>
                  {actor.phase && (
                    <text
                      x={x + width - 10}
                      y={y + 21}
                      textAnchor="end"
                      className="graph-actor-phase"
                    >
                      {truncateSvg(actor.phase, 12)}
                    </text>
                  )}
                  <text x={x + 12} y={y + 42} className="graph-actor-label">
                    {truncateSvg(actor.label, 24)}
                  </text>
                  <text x={x + 12} y={y + 60} className="graph-actor-meta">
                    {actor.kind === 'user'
                      ? `${actor.messageSentCount} enviadas`
                      : `${actor.messageSentCount}↑ ${actor.messageReceivedCount}↓ · ${actor.toolInvocationCount} tools`}
                    {actor.failedToolCount > 0
                      ? ` (${actor.failedToolCount} falha)`
                      : ''}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
}

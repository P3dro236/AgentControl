import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import {
  FitViewIcon,
  GitBranchIcon,
  GridSnapIcon,
  ResetLayoutIcon,
} from '../../shared/components/Icons';
import type {
  GraphLayoutId,
  SessionGraphModel,
} from '../../shared/ipc/contracts';

export type ConnectorDisplayMode = 'clean' | 'focus' | 'all';

interface ConnectorModeSpec {
  readonly id: ConnectorDisplayMode;
  readonly label: string;
  readonly title: string;
}

const CONNECTOR_MODE_SPECS: readonly ConnectorModeSpec[] = [
  {
    id: 'clean',
    label: 'Limpo',
    title:
      'Mostra fluxos principais limpos e revela rótulos ao passar o mouse ou selecionar',
  },
  {
    id: 'focus',
    label: 'Foco',
    title: 'Exibe mensagens apenas do card em foco ou selecionado',
  },
  {
    id: 'all',
    label: 'Todos',
    title: 'Exibe todos os conectores e rótulos simultaneamente',
  },
] as const;

interface GraphToolbarProps {
  readonly graph: SessionGraphModel | null;
  readonly loading: boolean;
  readonly layout: GraphLayoutId;
  readonly connectorMode: ConnectorDisplayMode;
  readonly snapEnabled: boolean;
  readonly hasCustomPositions: boolean;
  readonly canFit: boolean;
  readonly zoom: number;
  readonly onChangeLayout: (layout: GraphLayoutId) => void;
  readonly onChangeConnectorMode: (mode: ConnectorDisplayMode) => void;
  readonly onToggleSnap: () => void;
  readonly onResetLayout: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onResetZoom: () => void;
  readonly onFitToView: () => void;
  readonly onRefresh: () => void;
  readonly onClearSession?: () => void;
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

export function GraphToolbar({
  graph,
  loading,
  layout,
  connectorMode,
  snapEnabled,
  hasCustomPositions,
  canFit,
  zoom,
  onChangeLayout,
  onChangeConnectorMode,
  onToggleSnap,
  onResetLayout,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitToView,
  onRefresh,
  onClearSession,
}: GraphToolbarProps) {
  return (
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
        <fieldset className="layout-switcher" aria-label="Layout do fluxograma">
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

        <fieldset
          className="layout-switcher graph-mode-switcher"
          aria-label="Densidade de conectores"
        >
          {CONNECTOR_MODE_SPECS.map((spec) => (
            <button
              key={spec.id}
              type="button"
              aria-pressed={connectorMode === spec.id}
              className={
                connectorMode === spec.id
                  ? 'layout-btn layout-btn--active'
                  : 'layout-btn'
              }
              title={spec.title}
              onClick={() => onChangeConnectorMode(spec.id)}
            >
              {spec.label}
            </button>
          ))}
        </fieldset>

        <div className="graph-canvas-actions">
          <button
            type="button"
            className={
              snapEnabled
                ? 'rail-action-btn graph-tool-btn graph-snap-btn graph-snap-btn--active'
                : 'rail-action-btn graph-tool-btn graph-snap-btn'
            }
            aria-pressed={snapEnabled}
            aria-label="Alinhar cards à grade"
            title="Alinha automaticamente os cards à grade de 16px (segure Alt para mover livremente)"
            onClick={onToggleSnap}
          >
            <GridSnapIcon size={12} />
            <span>Grade</span>
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn graph-fit-btn"
            aria-label="Reorganizar cards"
            title="Restaura as posições automáticas sem sobreposição"
            onClick={onResetLayout}
            disabled={!hasCustomPositions}
          >
            <ResetLayoutIcon size={12} />
            <span>Reorganizar</span>
          </button>
        </div>

        <div className="zoom-controls">
          <button
            type="button"
            className="rail-action-btn graph-tool-btn"
            aria-label="Diminuir zoom"
            onClick={onZoomOut}
          >
            −
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn graph-zoom-pct-btn tabular"
            aria-label="Resetar zoom para 100%"
            onClick={onResetZoom}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn"
            aria-label="Aumentar zoom"
            onClick={onZoomIn}
          >
            +
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn graph-fit-btn"
            aria-label="Ajustar grafo à tela"
            onClick={onFitToView}
            disabled={!canFit}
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
  );
}

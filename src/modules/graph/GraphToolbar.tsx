import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import { formatTokenCount } from '../../core/domain/usage-format';
import {
  ChartIcon,
  FitViewIcon,
  GridSnapIcon,
  ResetLayoutIcon,
} from '../../shared/components/Icons';
import {
  getGraphLayoutBestFor,
  getGraphLayoutLabel,
  type TranslationKey,
  useI18n,
} from '../../shared/i18n';
import type {
  GraphLayoutId,
  SessionGraphModel,
} from '../../shared/ipc/contracts';

export type ConnectorDisplayMode = 'clean' | 'focus' | 'all';

interface ConnectorModeSpec {
  readonly id: ConnectorDisplayMode;
  readonly labelKey: TranslationKey;
  readonly titleKey: TranslationKey;
}

const CONNECTOR_MODE_SPECS: readonly ConnectorModeSpec[] = [
  {
    id: 'clean',
    labelKey: 'graph.connector.clean',
    titleKey: 'graph.connector.cleanTitle',
  },
  {
    id: 'focus',
    labelKey: 'graph.connector.focus',
    titleKey: 'graph.connector.focusTitle',
  },
  {
    id: 'all',
    labelKey: 'graph.connector.all',
    titleKey: 'graph.connector.allTitle',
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
  readonly usageOpen?: boolean;
  readonly onToggleUsage?: () => void;
}

function statusLabelKey(state: SessionGraphModel['state']): TranslationKey {
  if (state === 'active') {
    return 'graph.status.running';
  }
  if (state === 'failed') {
    return 'graph.status.failed';
  }
  if (state === 'completed') {
    return 'graph.status.completed';
  }
  return 'graph.status.none';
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
  usageOpen = false,
  onToggleUsage,
}: GraphToolbarProps) {
  const { locale, t } = useI18n();
  const usage = graph?.insights?.usage;
  const loopCount = graph?.insights?.loops.length ?? 0;
  return (
    <div className="graph-toolbar">
      <div className="graph-toolbar-left">
        {graph?.session && (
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
              {t(statusLabelKey(graph.state))}
            </span>
            {graph.session.observedLate && (
              <span className="late-badge">{t('projects.observedLate')}</span>
            )}
            {onClearSession && (
              <button
                type="button"
                className="rail-link-btn graph-clear-btn"
                onClick={onClearSession}
              >
                {t('graph.clearSelection')}
              </button>
            )}
          </>
        )}
      </div>

      <div className="graph-toolbar-right">
        <fieldset
          className="layout-switcher"
          aria-label={t('graph.layoutAria')}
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
              title={getGraphLayoutBestFor(locale, spec.id, spec.bestFor)}
              onClick={() => onChangeLayout(spec.id)}
            >
              {getGraphLayoutLabel(locale, spec.id, spec.shortLabel)}
            </button>
          ))}
        </fieldset>

        <fieldset
          className="layout-switcher graph-mode-switcher"
          aria-label={t('graph.connectorAria')}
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
              title={t(spec.titleKey)}
              onClick={() => onChangeConnectorMode(spec.id)}
            >
              {t(spec.labelKey)}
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
            aria-label={t('graph.snapAria')}
            title={t('graph.snapTitle')}
            onClick={onToggleSnap}
          >
            <GridSnapIcon size={13} />
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn graph-fit-btn"
            aria-label={t('graph.resetLayoutAria')}
            title={t('graph.resetLayoutTitle')}
            onClick={onResetLayout}
            disabled={!hasCustomPositions}
          >
            <ResetLayoutIcon size={13} />
          </button>
        </div>

        <div className="zoom-controls">
          <button
            type="button"
            className="rail-action-btn graph-tool-btn"
            aria-label={t('graph.zoomOutAria')}
            onClick={onZoomOut}
          >
            −
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn graph-zoom-pct-btn tabular"
            aria-label={t('graph.zoomResetAria')}
            onClick={onResetZoom}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn"
            aria-label={t('graph.zoomInAria')}
            onClick={onZoomIn}
          >
            +
          </button>
          <button
            type="button"
            className="rail-action-btn graph-tool-btn graph-fit-btn"
            aria-label={t('graph.fitAria')}
            title={t('graph.fitTitle')}
            onClick={onFitToView}
            disabled={!canFit}
          >
            <FitViewIcon size={13} />
          </button>
        </div>

        {onToggleUsage && graph?.session && (
          <button
            type="button"
            className={
              usageOpen
                ? 'rail-action-btn graph-tool-btn graph-usage-btn graph-snap-btn--active'
                : 'rail-action-btn graph-tool-btn graph-usage-btn'
            }
            aria-pressed={usageOpen}
            title={t('usage.openTitle')}
            onClick={onToggleUsage}
          >
            <ChartIcon size={13} />
            <span>
              {t('usage.heading')}
              {usage && (
                <span className="tabular">
                  {' '}
                  {formatTokenCount(usage.total.totalTokens, locale)}
                </span>
              )}
            </span>
            {loopCount > 0 && (
              <span className="graph-usage-loops tabular">
                ↻ {t('usage.loopCount', { count: loopCount })}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          className="rail-action-btn graph-tool-btn"
          onClick={onRefresh}
          disabled={loading}
        >
          {t('common.refresh')}
        </button>
      </div>
    </div>
  );
}

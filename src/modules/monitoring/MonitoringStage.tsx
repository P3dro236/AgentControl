import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { LiveCaptureState } from '../../app/useLiveCaptureSync';
import { cleanOptionalMessageText } from '../../core/domain/message-text';
import { collectProjectFileChanges } from '../../core/domain/session-graph';
import {
  ActivityIcon,
  PanelLeftIcon,
  PauseIcon,
} from '../../shared/components/Icons';
import {
  PanelResizeHandle,
  useResizableWidth,
} from '../../shared/components/PanelResizeHandle';
import { useI18n } from '../../shared/i18n';
import type {
  GraphLayoutId,
  IntegrationHarnessId,
  PersistedEvent,
  ProjectRecord,
  SessionGraphModel,
  SystemStatus,
} from '../../shared/ipc/contracts';
import { MemoryWorkspacePanel } from '../context/MemoryWorkspacePanel';
import { ProjectFilesPanel } from '../files/ProjectFilesPanel';
import { GraphInspectorPanel } from '../graph/GraphInspectorPanel';
import {
  type GraphSelection,
  SessionGraphCanvas,
} from '../graph/SessionGraphCanvas';
import { HistoryWorkspacePanel } from '../history/HistoryWorkspacePanel';
import { SkillsWorkspacePanel } from '../skills/SkillsWorkspacePanel';
import { IntegrationPanel } from './IntegrationPanel';

export type StatusLoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly status: SystemStatus }
  | { readonly kind: 'error'; readonly message: string };

export type WorkspaceTab =
  'graph' | 'files' | 'memory' | 'skills' | 'history' | 'integration';

const STAGE_TAB_KEYS: readonly (readonly [
  WorkspaceTab,
  (
    | 'monitoring.tab.graph'
    | 'monitoring.tab.files'
    | 'monitoring.tab.memory'
    | 'monitoring.tab.skills'
    | 'monitoring.tab.history'
    | 'monitoring.tab.integration'
  ),
])[] = [
  ['graph', 'monitoring.tab.graph'],
  ['files', 'monitoring.tab.files'],
  ['memory', 'monitoring.tab.memory'],
  ['skills', 'monitoring.tab.skills'],
  ['history', 'monitoring.tab.history'],
  ['integration', 'monitoring.tab.integration'],
];

const LIVE_SYNC_LABEL_KEYS: Record<
  LiveCaptureState,
  | 'monitoring.sync.live'
  | 'monitoring.sync.paused'
  | 'monitoring.sync.manual'
  | 'monitoring.sync.attention'
> = {
  live: 'monitoring.sync.live',
  paused: 'monitoring.sync.paused',
  manual: 'monitoring.sync.manual',
  attention: 'monitoring.sync.attention',
};

interface MonitoringStageProps {
  readonly railOpen: boolean;
  readonly leftSidebarWidth?: number;
  readonly liveSyncState: LiveCaptureState;
  readonly liveSyncPaused: boolean;
  readonly selectedProject: ProjectRecord | null;
  readonly events: readonly PersistedEvent[];
  readonly graph: SessionGraphModel | null;
  readonly graphLoading: boolean;
  readonly graphLayout: GraphLayoutId;
  readonly activeTab: WorkspaceTab;
  readonly focusedDiffPath: string | null;
  readonly openCreateSkillSignal?: number;
  readonly integrationVersion?: number;
  readonly captureHarness?: IntegrationHarnessId;
  readonly onCaptureHarnessChange?: (harness: IntegrationHarnessId) => void;
  readonly localeVersion?: number;
  readonly optionsOpen?: boolean;
  readonly onToggleRail: () => void;
  readonly onRightSidebarWidthChange?: (width: number) => void;
  readonly onLiveSyncClick: () => void;
  readonly onChangeTab: (tab: WorkspaceTab) => void;
  readonly onChangeGraphLayout: (layout: GraphLayoutId) => void;
  readonly onOpenFileDiff: (relativePath: string) => void;
  readonly onRefreshEvents: () => void;
  readonly onClearSession: () => void;
  readonly onProjectUpdated?: (project: ProjectRecord) => void;
  readonly onInspectSessionInGraph?: (sessionId: string) => void;
  readonly onSessionDeleted?: (sessionId: string) => void;
  readonly onOpenCaptureOptions?: () => void;
}

const INSPECTOR_WIDTH_STORAGE_KEY = 'agent-control:inspector-width';
const DEFAULT_INSPECTOR_WIDTH_PX = 320;
const MIN_INSPECTOR_WIDTH_PX = 240;
const MAX_INSPECTOR_WIDTH_PX = 640;

function summarizeEventPayload(record: PersistedEvent): string {
  const { data } = record.event;
  if (typeof data.path === 'string') {
    if (typeof data.previousPath === 'string') {
      return `${data.previousPath} → ${data.path}`;
    }
    return data.path;
  }
  if (typeof data.toolName === 'string') {
    const status = typeof data.status === 'string' ? ` (${data.status})` : '';
    return `${data.toolName}${status}`;
  }
  const cleanedSummary =
    cleanOptionalMessageText(data.summary) ??
    cleanOptionalMessageText(data.content);
  if (cleanedSummary) {
    return cleanedSummary;
  }
  if (typeof data.code === 'string') {
    return data.code;
  }
  return '—';
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toISOString().slice(11, 23);
}

export function MonitoringStage({
  railOpen,
  leftSidebarWidth = 0,
  liveSyncState,
  liveSyncPaused,
  selectedProject,
  events,
  graph,
  graphLoading,
  graphLayout,
  activeTab,
  focusedDiffPath,
  openCreateSkillSignal = 0,
  integrationVersion = 0,
  captureHarness,
  onCaptureHarnessChange,
  localeVersion = 0,
  optionsOpen = false,
  onToggleRail,
  onRightSidebarWidthChange,
  onLiveSyncClick,
  onChangeTab,
  onChangeGraphLayout,
  onOpenFileDiff,
  onRefreshEvents,
  onClearSession,
  onProjectUpdated,
  onInspectSessionInGraph,
  onSessionDeleted,
  onOpenCaptureOptions,
}: MonitoringStageProps) {
  const { t } = useI18n();
  const scopeKey = `${selectedProject?.id ?? ''}:${graph?.session?.id ?? ''}`;
  const [selectionState, setSelectionState] = useState<{
    readonly key: string;
    readonly selection: GraphSelection;
  } | null>(null);
  const selection =
    selectionState?.key === scopeKey ? selectionState.selection : null;
  const setSelection = (next: GraphSelection | null) => {
    setSelectionState(next ? { key: scopeKey, selection: next } : null);
  };

  const [memoryVisited, setMemoryVisited] = useState(activeTab === 'memory');
  const [skillsVisited, setSkillsVisited] = useState(activeTab === 'skills');
  const [historyVisited, setHistoryVisited] = useState(activeTab === 'history');
  const inspectorResize = useResizableWidth({
    storageKey: INSPECTOR_WIDTH_STORAGE_KEY,
    defaultWidth: DEFAULT_INSPECTOR_WIDTH_PX,
    minWidth: MIN_INSPECTOR_WIDTH_PX,
    maxWidth: MAX_INSPECTOR_WIDTH_PX,
    reservedWidth: leftSidebarWidth,
  });

  const inspectorVisible =
    activeTab === 'graph' &&
    graph !== null &&
    graph.state !== 'empty' &&
    selection !== null &&
    (selection.kind === 'edge' ||
      (selection.kind === 'actor' &&
        graph.actors.some((actor) => actor.id === selection.id)) ||
      (selection.kind === 'tool' &&
        (() => {
          const tool = graph.tools.find((item) => item.id === selection.id);
          return Boolean(
            tool && graph.actors.some((actor) => actor.id === tool.agentId),
          );
        })()));

  useEffect(() => {
    onRightSidebarWidthChange?.(inspectorVisible ? inspectorResize.width : 0);
  }, [inspectorVisible, inspectorResize.width, onRightSidebarWidthChange]);
  const tabRefs = useRef<
    Partial<Record<WorkspaceTab, HTMLButtonElement | null>>
  >({});

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % STAGE_TAB_KEYS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        (currentIndex - 1 + STAGE_TAB_KEYS.length) % STAGE_TAB_KEYS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = STAGE_TAB_KEYS.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextTab = STAGE_TAB_KEYS[nextIndex]?.[0];
    if (nextTab) {
      onChangeTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };
  useEffect(() => {
    if (activeTab === 'memory') {
      setMemoryVisited(true);
    }
    if (activeTab === 'skills') {
      setSkillsVisited(true);
    }
    if (activeTab === 'history') {
      setHistoryVisited(true);
    }
  }, [activeTab]);

  const fileChanges =
    graph && graph.fileChanges.length > 0
      ? graph.fileChanges
      : collectProjectFileChanges(events, selectedProject?.rootPath);

  return (
    <main className="monitoring-stage" aria-label={t('monitoring.ariaLabel')}>
      <div className="stage-bar">
        <button
          type="button"
          className="stage-bar-icon-btn"
          title={t('monitoring.toggleSidebarTitle')}
          aria-label={
            railOpen
              ? t('monitoring.collapseSidebar')
              : t('monitoring.expandSidebar')
          }
          aria-expanded={railOpen}
          aria-controls="workspace-left-rail"
          onClick={onToggleRail}
        >
          <PanelLeftIcon size={15} />
        </button>

        <span className="stage-bar-divider" aria-hidden="true" />

        <div
          className="stage-tabs"
          role="tablist"
          aria-label={t('monitoring.tabsAriaLabel')}
        >
          {STAGE_TAB_KEYS.map(([id, labelKey], index) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`stage-tab-${id}`}
              type="button"
              role="tab"
              tabIndex={activeTab === id ? 0 : -1}
              aria-selected={activeTab === id}
              aria-controls={`stage-panel-${id}`}
              className={
                activeTab === id ? 'stage-tab stage-tab--active' : 'stage-tab'
              }
              onClick={() => onChangeTab(id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>

        <div className="stage-bar-right">
          {selectedProject && (
            <span className="stage-project-label">{selectedProject.name}</span>
          )}
          <button
            type="button"
            className={`live-sync-btn live-sync-btn--${liveSyncState}`}
            aria-label={
              liveSyncState === 'manual'
                ? t('monitoring.sync.ariaManual')
                : liveSyncPaused
                  ? t('monitoring.sync.ariaPaused')
                  : t('monitoring.sync.ariaLive')
            }
            onClick={onLiveSyncClick}
          >
            {liveSyncPaused ? (
              <PauseIcon size={13} />
            ) : (
              <ActivityIcon size={13} />
            )}
            <span>{t(LIVE_SYNC_LABEL_KEYS[liveSyncState])}</span>
          </button>
        </div>
      </div>

      <div
        className="stage-content"
        role="tabpanel"
        id={`stage-panel-${activeTab}`}
        aria-labelledby={`stage-tab-${activeTab}`}
      >
        {activeTab === 'graph' && (
          <div
            className="graph-workspace"
            style={
              {
                '--inspector-width': `${inspectorResize.width}px`,
              } as CSSProperties
            }
          >
            <SessionGraphCanvas
              graph={graph}
              loading={graphLoading}
              layout={graphLayout}
              selection={selection}
              onSelect={setSelection}
              onChangeLayout={onChangeGraphLayout}
              onRefresh={onRefreshEvents}
              onClearSession={graph?.session ? onClearSession : undefined}
              onOpenIntegration={() => onChangeTab('integration')}
            />
            {inspectorVisible && graph && selection && (
              <>
                <PanelResizeHandle
                  side="right"
                  label={t('shell.resizeRightRail')}
                  width={inspectorResize.width}
                  minWidth={inspectorResize.minWidth}
                  maxWidth={inspectorResize.maxWidth}
                  isResizing={inspectorResize.isResizing}
                  onStartResize={() => inspectorResize.setIsResizing(true)}
                  onResize={inspectorResize.setWidth}
                  onEndResize={(finalWidth) => {
                    inspectorResize.setIsResizing(false);
                    inspectorResize.commitWidth(finalWidth);
                  }}
                  onReset={inspectorResize.resetWidth}
                />
                <GraphInspectorPanel
                  key={selection.id}
                  graph={graph}
                  selection={selection}
                  escapeDisabled={optionsOpen}
                  onClose={() => setSelection(null)}
                  onOpenFileDiff={onOpenFileDiff}
                />
              </>
            )}
          </div>
        )}

        {activeTab === 'files' && (
          <ProjectFilesPanel
            project={selectedProject}
            fileChanges={fileChanges}
            initialSelectedPath={focusedDiffPath}
            localeVersion={localeVersion}
          />
        )}

        {(memoryVisited || activeTab === 'memory') && (
          <div className="memory-tab-host" hidden={activeTab !== 'memory'}>
            <MemoryWorkspacePanel
              project={selectedProject}
              localeVersion={localeVersion}
              onProjectUpdated={onProjectUpdated}
            />
          </div>
        )}

        {(skillsVisited || activeTab === 'skills') && (
          <div className="memory-tab-host" hidden={activeTab !== 'skills'}>
            <SkillsWorkspacePanel
              project={selectedProject}
              openCreateSkillSignal={openCreateSkillSignal}
              localeVersion={localeVersion}
            />
          </div>
        )}

        {(historyVisited || activeTab === 'history') && (
          <div className="memory-tab-host" hidden={activeTab !== 'history'}>
            <HistoryWorkspacePanel
              project={selectedProject}
              localeVersion={localeVersion}
              onInspectSessionInGraph={(sessionId) =>
                onInspectSessionInGraph?.(sessionId)
              }
              onSessionDeleted={(sessionId) => onSessionDeleted?.(sessionId)}
            />
          </div>
        )}

        {activeTab === 'integration' && (
          <div className="stage-surface stage-surface--scroll">
            {selectedProject ? (
              <>
                <IntegrationPanel
                  project={selectedProject}
                  harness={captureHarness}
                  onHarnessChange={onCaptureHarnessChange}
                  mode="status"
                  refreshVersion={integrationVersion + localeVersion}
                  onSynced={onRefreshEvents}
                  onOpenSettings={onOpenCaptureOptions}
                />

                <section
                  className="events-panel"
                  aria-labelledby="events-heading"
                >
                  <div className="diagnostics-header">
                    <h2 id="events-heading" className="panel-heading">
                      {t('monitoring.eventsHeading', { count: events.length })}
                    </h2>
                    <button
                      type="button"
                      className="rail-action-btn"
                      onClick={onRefreshEvents}
                    >
                      {t('common.refresh')}
                    </button>
                  </div>

                  {events.length === 0 ? (
                    <p className="diagnostics-message">
                      {t('monitoring.eventsEmpty')}
                    </p>
                  ) : (
                    <ul className="events-list">
                      {events.map((record) => (
                        <li key={record.event.id} className="event-row">
                          <span className="event-time tabular">
                            {formatTime(record.event.occurredAt)}
                          </span>
                          <span className="event-type tabular">
                            {record.event.type}
                          </span>
                          <span className="event-source tabular">
                            {record.event.source.harness}
                          </span>
                          <span
                            className={
                              record.event.fidelity === 'inferred'
                                ? 'fidelity-badge fidelity-badge--inferred tabular'
                                : 'fidelity-badge fidelity-badge--observed tabular'
                            }
                          >
                            {record.event.fidelity === 'inferred'
                              ? t('common.inferredCap')
                              : t('common.observed')}
                          </span>
                          <span className="event-summary tabular">
                            {summarizeEventPayload(record)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            ) : (
              <p className="diagnostics-message">{t('common.selectProject')}</p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

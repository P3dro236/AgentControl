import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { LiveCaptureState } from '../../app/useLiveCaptureSync';
import { listProjectRoots } from '../../core/domain/project';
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
import { UsageOverviewPanel } from '../usage/UsageOverviewPanel';
import { UsagePanel } from '../usage/UsagePanel';
import { HarnessEventsSection } from './HarnessEventsSection';
import { IntegrationPanel } from './IntegrationPanel';

export type StatusLoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly status: SystemStatus }
  | { readonly kind: 'error'; readonly message: string };

export type WorkspaceTab =
  'graph' | 'files' | 'memory' | 'skills' | 'history' | 'usage' | 'integration';

const STAGE_TAB_KEYS: readonly (readonly [
  WorkspaceTab,
  (
    | 'monitoring.tab.graph'
    | 'monitoring.tab.files'
    | 'monitoring.tab.memory'
    | 'monitoring.tab.skills'
    | 'monitoring.tab.history'
    | 'monitoring.tab.usage'
    | 'monitoring.tab.integration'
  ),
])[] = [
  ['graph', 'monitoring.tab.graph'],
  ['files', 'monitoring.tab.files'],
  ['memory', 'monitoring.tab.memory'],
  ['skills', 'monitoring.tab.skills'],
  ['history', 'monitoring.tab.history'],
  ['usage', 'monitoring.tab.usage'],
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
  readonly captureHarnessReady?: boolean;
  readonly onCaptureHarnessChange?: (harness: IntegrationHarnessId) => void;
  readonly onProjectRelocated?: (
    project: ProjectRecord,
    mergedProjectId?: string,
  ) => void;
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
  /** Abre a conversa inteira, que pode ser de outro projeto. */
  readonly onOpenConversation?: (projectId: string, sessionId: string) => void;
  readonly onSessionDeleted?: (sessionId: string) => void;
  readonly onOpenCaptureOptions?: () => void;
  readonly onOpenUsageOptions?: () => void;
  /** Informado apenas quando ainda não há projetos cadastrados. */
  readonly onAddFirstProject?: () => void;
}

interface StagePanelProps {
  readonly id: WorkspaceTab;
  readonly activeTab: WorkspaceTab;
  readonly animated?: boolean;
  readonly children: ReactNode;
}

function StagePanel({
  id,
  activeTab,
  animated = false,
  children,
}: StagePanelProps) {
  return (
    <div
      className={animated ? 'stage-panel stage-panel--animated' : 'stage-panel'}
      role="tabpanel"
      id={`stage-panel-${id}`}
      aria-labelledby={`stage-tab-${id}`}
      hidden={activeTab !== id}
    >
      {children}
    </div>
  );
}

const INSPECTOR_WIDTH_STORAGE_KEY = 'agent-control:inspector-width';
const DEFAULT_INSPECTOR_WIDTH_PX = 320;
const MIN_INSPECTOR_WIDTH_PX = 240;
const MAX_INSPECTOR_WIDTH_PX = 640;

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
  captureHarness = 'antigravity',
  captureHarnessReady = true,
  onCaptureHarnessChange,
  onProjectRelocated,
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
  onOpenConversation,
  onSessionDeleted,
  onOpenCaptureOptions,
  onOpenUsageOptions,
  onAddFirstProject,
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

  const [filesVisited, setFilesVisited] = useState(activeTab === 'files');
  const [memoryVisited, setMemoryVisited] = useState(activeTab === 'memory');
  const [skillsVisited, setSkillsVisited] = useState(activeTab === 'skills');
  const [historyVisited, setHistoryVisited] = useState(activeTab === 'history');
  // Só o clique anima a troca; teclado e atalhos continuam imediatos.
  const [clickedTab, setClickedTab] = useState<WorkspaceTab | null>(null);
  const animateTab = clickedTab === activeTab;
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

  // O inspetor cobre o painel de consumo; ao fechá-lo, o painel volta.
  const [usageOpen, setUsageOpen] = useState(false);
  const [timelineFocus, setTimelineFocus] = useState<string | null>(null);
  const usageVisible =
    activeTab === 'graph' &&
    usageOpen &&
    !inspectorVisible &&
    Boolean(graph?.session);
  const rightPanelVisible = inspectorVisible || usageVisible;
  const closeUsage = useCallback(() => {
    setUsageOpen(false);
    setTimelineFocus(null);
  }, []);
  const toggleUsage = () => {
    if (usageVisible) {
      closeUsage();
      return;
    }
    setSelection(null);
    setUsageOpen(true);
  };

  useEffect(() => {
    onRightSidebarWidthChange?.(rightPanelVisible ? inspectorResize.width : 0);
  }, [rightPanelVisible, inspectorResize.width, onRightSidebarWidthChange]);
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
      setClickedTab(null);
      onChangeTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };
  useEffect(() => {
    setClickedTab((current) => (current === activeTab ? current : null));
    if (activeTab === 'files') {
      setFilesVisited(true);
    }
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

  const liveSyncLabel = t(LIVE_SYNC_LABEL_KEYS[liveSyncState]);
  const liveSyncHint = t(
    liveSyncState === 'manual'
      ? 'monitoring.sync.ariaManual'
      : liveSyncPaused
        ? 'monitoring.sync.ariaPaused'
        : 'monitoring.sync.ariaLive',
  );
  const fileChanges =
    graph && graph.fileChanges.length > 0
      ? graph.fileChanges
      : collectProjectFileChanges(
          events,
          selectedProject ? listProjectRoots(selectedProject) : undefined,
        );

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
          className={
            animateTab ? 'stage-tabs stage-tabs--animated' : 'stage-tabs'
          }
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
              onClick={(event) => {
                if (id !== activeTab) {
                  setClickedTab(event.detail > 0 ? id : null);
                }
                onChangeTab(id);
              }}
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
            aria-label={`${liveSyncLabel}: ${liveSyncHint}`}
            onClick={onLiveSyncClick}
          >
            {liveSyncPaused ? (
              <PauseIcon size={13} />
            ) : (
              <ActivityIcon size={13} />
            )}
            <span>{liveSyncLabel}</span>
          </button>
        </div>
      </div>

      <div className="stage-content">
        <StagePanel id="graph" activeTab={activeTab}>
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
                usageOpen={usageVisible}
                onToggleUsage={toggleUsage}
                onOpenIntegration={() => onChangeTab('integration')}
                onAddFirstProject={onAddFirstProject}
              />
              {rightPanelVisible && graph && (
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
                  {inspectorVisible && selection ? (
                    <GraphInspectorPanel
                      key={selection.id}
                      graph={graph}
                      selection={selection}
                      escapeDisabled={optionsOpen}
                      onClose={() => setSelection(null)}
                      onOpenFileDiff={onOpenFileDiff}
                    />
                  ) : (
                    <UsagePanel
                      graph={graph}
                      focusedEventId={timelineFocus}
                      escapeDisabled={optionsOpen}
                      onFocusEvent={setTimelineFocus}
                      onSelect={setSelection}
                      onOpenSession={(sessionId, eventId) => {
                        setTimelineFocus(eventId ?? null);
                        onInspectSessionInGraph?.(sessionId);
                      }}
                      onOpenSettings={onOpenUsageOptions}
                      onOpenOverview={() => onChangeTab('usage')}
                      onClose={closeUsage}
                    />
                  )}
                </>
              )}
            </div>
          )}
        </StagePanel>

        <StagePanel id="files" activeTab={activeTab} animated={animateTab}>
          {(filesVisited || activeTab === 'files') && (
            <ProjectFilesPanel
              project={selectedProject}
              fileChanges={fileChanges}
              active={activeTab === 'files'}
              initialSelectedPath={
                activeTab === 'files' ? focusedDiffPath : null
              }
              localeVersion={localeVersion}
            />
          )}
        </StagePanel>

        <StagePanel id="memory" activeTab={activeTab} animated={animateTab}>
          {(memoryVisited || activeTab === 'memory') && (
            <MemoryWorkspacePanel
              project={selectedProject}
              localeVersion={localeVersion}
              onProjectUpdated={onProjectUpdated}
            />
          )}
        </StagePanel>

        <StagePanel id="skills" activeTab={activeTab} animated={animateTab}>
          {(skillsVisited || activeTab === 'skills') && (
            <SkillsWorkspacePanel
              project={selectedProject}
              openCreateSkillSignal={openCreateSkillSignal}
              localeVersion={localeVersion}
            />
          )}
        </StagePanel>

        <StagePanel id="history" activeTab={activeTab} animated={animateTab}>
          {(historyVisited || activeTab === 'history') && (
            <HistoryWorkspacePanel
              project={selectedProject}
              localeVersion={localeVersion}
              onInspectSessionInGraph={(sessionId) =>
                onInspectSessionInGraph?.(sessionId)
              }
              onSessionDeleted={(sessionId) => onSessionDeleted?.(sessionId)}
            />
          )}
        </StagePanel>

        <StagePanel id="usage" activeTab={activeTab} animated={animateTab}>
          {activeTab === 'usage' && (
            <UsageOverviewPanel
              project={selectedProject}
              refreshToken={events}
              onOpenConversation={(projectId, sessionId) => {
                setSelection(null);
                setTimelineFocus(null);
                setUsageOpen(true);
                onOpenConversation?.(projectId, sessionId);
              }}
              onOpenSettings={onOpenUsageOptions}
            />
          )}
        </StagePanel>

        <StagePanel
          id="integration"
          activeTab={activeTab}
          animated={animateTab}
        >
          {activeTab === 'integration' && (
            <div className="stage-surface stage-surface--scroll">
              {selectedProject && !captureHarnessReady ? (
                <p
                  className="diagnostics-message loading-message-delayed"
                  role="status"
                >
                  {t('common.loading')}
                </p>
              ) : selectedProject ? (
                <>
                  <IntegrationPanel
                    project={selectedProject}
                    harness={captureHarness}
                    onHarnessChange={onCaptureHarnessChange}
                    onProjectRelocated={onProjectRelocated}
                    mode="status"
                    refreshVersion={integrationVersion + localeVersion}
                    onSynced={onRefreshEvents}
                    onOpenSettings={onOpenCaptureOptions}
                  />

                  <HarnessEventsSection
                    key={`${selectedProject.id}:${captureHarness}`}
                    projectId={selectedProject.id}
                    harness={captureHarness}
                    refreshToken={events}
                    onRefresh={onRefreshEvents}
                  />
                </>
              ) : (
                <p className="diagnostics-message">
                  {t('common.selectProject')}
                </p>
              )}
            </div>
          )}
        </StagePanel>
      </div>
    </main>
  );
}

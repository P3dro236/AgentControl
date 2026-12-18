import { useEffect, useState } from 'react';
import { collectProjectFileChanges } from '../../core/domain/session-graph';
import type {
  GraphLayoutId,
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
import { AntigravityPanel } from './AntigravityPanel';

export type StatusLoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly status: SystemStatus }
  | { readonly kind: 'error'; readonly message: string };

export type WorkspaceTab =
  'graph' | 'files' | 'memory' | 'skills' | 'history' | 'integration';

interface MonitoringStageProps {
  readonly statusState: StatusLoadState;
  readonly selectedProject: ProjectRecord | null;
  readonly events: readonly PersistedEvent[];
  readonly graph: SessionGraphModel | null;
  readonly graphLoading: boolean;
  readonly graphLayout: GraphLayoutId;
  readonly activeTab: WorkspaceTab;
  readonly focusedDiffPath: string | null;
  readonly openCreateSkillSignal?: number;
  readonly onChangeTab: (tab: WorkspaceTab) => void;
  readonly onChangeGraphLayout: (layout: GraphLayoutId) => void;
  readonly onOpenFileDiff: (relativePath: string) => void;
  readonly onRefreshEvents: () => void;
  readonly onClearSession: () => void;
  readonly onProjectUpdated?: (project: ProjectRecord) => void;
  readonly onInspectSessionInGraph?: (sessionId: string) => void;
  readonly onSessionDeleted?: (sessionId: string) => void;
}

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
  if (typeof data.summary === 'string' && data.summary.length > 0) {
    return data.summary;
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
  statusState,
  selectedProject,
  events,
  graph,
  graphLoading,
  graphLayout,
  activeTab,
  focusedDiffPath,
  openCreateSkillSignal = 0,
  onChangeTab,
  onChangeGraphLayout,
  onOpenFileDiff,
  onRefreshEvents,
  onClearSession,
  onProjectUpdated,
  onInspectSessionInGraph,
  onSessionDeleted,
}: MonitoringStageProps) {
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
    <main className="monitoring-stage" aria-label="Monitoramento de execução">
      <div className="stage-tabs" role="tablist" aria-label="Visões do projeto">
        {(
          [
            ['graph', 'Fluxograma'],
            ['files', 'Arquivos e Diffs'],
            ['memory', 'Memória'],
            ['skills', 'Skills'],
            ['history', 'Histórico'],
            ['integration', 'Integração e Eventos'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={
              activeTab === id ? 'stage-tab stage-tab--active' : 'stage-tab'
            }
            onClick={() => onChangeTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="stage-content">
        {activeTab === 'graph' && (
          <div className="graph-workspace">
            <SessionGraphCanvas
              graph={graph}
              loading={graphLoading}
              layout={graphLayout}
              selection={selection}
              onSelect={setSelection}
              onChangeLayout={onChangeGraphLayout}
              onRefresh={onRefreshEvents}
              onClearSession={graph?.session ? onClearSession : undefined}
            />
            {graph && graph.state !== 'empty' && selection && (
              <GraphInspectorPanel
                key={selection.id}
                graph={graph}
                selection={selection}
                onClose={() => setSelection(null)}
                onOpenFileDiff={onOpenFileDiff}
              />
            )}
          </div>
        )}

        {activeTab === 'files' && (
          <ProjectFilesPanel
            project={selectedProject}
            fileChanges={fileChanges}
            initialSelectedPath={focusedDiffPath}
          />
        )}

        {(memoryVisited || activeTab === 'memory') && (
          <div className="memory-tab-host" hidden={activeTab !== 'memory'}>
            <MemoryWorkspacePanel
              project={selectedProject}
              onProjectUpdated={onProjectUpdated}
            />
          </div>
        )}

        {(skillsVisited || activeTab === 'skills') && (
          <div className="memory-tab-host" hidden={activeTab !== 'skills'}>
            <SkillsWorkspacePanel
              project={selectedProject}
              openCreateSkillSignal={openCreateSkillSignal}
            />
          </div>
        )}

        {(historyVisited || activeTab === 'history') && (
          <div className="memory-tab-host" hidden={activeTab !== 'history'}>
            <HistoryWorkspacePanel
              project={selectedProject}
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
                <AntigravityPanel
                  project={selectedProject}
                  onSynced={onRefreshEvents}
                />

                <section
                  className="events-panel"
                  aria-labelledby="events-heading"
                >
                  <div className="diagnostics-header">
                    <h2 id="events-heading" className="panel-heading">
                      Eventos persistidos · {selectedProject.name} (
                      {events.length})
                    </h2>
                    <button
                      type="button"
                      className="rail-action-btn"
                      onClick={onRefreshEvents}
                    >
                      Atualizar
                    </button>
                  </div>

                  {events.length === 0 ? (
                    <p className="diagnostics-message">
                      Nenhum evento persistido para este projeto ainda. Crie ou
                      edite um arquivo no diretório monitorado para registrar
                      eventos reais.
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
                                : 'fidelity-badge tabular'
                            }
                          >
                            {record.event.fidelity}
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
              <p className="diagnostics-message">
                Registre ou selecione um projeto na barra lateral para
                configurar o Antigravity e consultar eventos persistidos.
              </p>
            )}
          </div>
        )}
      </div>

      <footer className="status-bar">
        {statusState.kind === 'loading' && (
          <span className="status-bar-item" role="status">
            Consultando runtime local via IPC...
          </span>
        )}
        {statusState.kind === 'error' && (
          <span className="status-bar-item status-bar-item--error" role="alert">
            {statusState.message}
          </span>
        )}
        {statusState.kind === 'ready' && (
          <>
            <span className="status-bar-item tabular">
              {statusState.status.persistence.engine} (
              {statusState.status.persistence.journalMode})
            </span>
            <span className="status-bar-sep" aria-hidden="true">
              ·
            </span>
            <span className="status-bar-item tabular">
              v{statusState.status.persistence.schemaVersion} ·{' '}
              {statusState.status.persistence.appliedMigrations}{' '}
              {statusState.status.persistence.appliedMigrations === 1
                ? 'migração'
                : 'migrações'}
            </span>
            <span className="status-bar-sep" aria-hidden="true">
              ·
            </span>
            <span className="status-bar-item">
              {statusState.status.ipc.contextIsolated &&
              statusState.status.ipc.sandboxed
                ? 'Isolado + Sandbox'
                : 'Não isolado'}
            </span>
            <span className="status-bar-sep" aria-hidden="true">
              ·
            </span>
            <span
              className={
                statusState.status.persistence.healthy
                  ? 'status-bar-item'
                  : 'status-bar-item status-bar-item--error'
              }
            >
              {statusState.status.persistence.healthy
                ? 'Saudável'
                : 'Degradado'}
            </span>
            <span className="status-bar-spacer" />
            <span className="status-bar-item tabular">
              Electron {statusState.status.runtime.electron} · Node{' '}
              {statusState.status.runtime.node}
            </span>
            <span className="phase-tag phase-tag--compact tabular">Fase 7</span>
          </>
        )}
      </footer>
    </main>
  );
}

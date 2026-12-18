import { ARCHITECTURE_MODULES } from '../../core/domain/modules';
import { ActivityIcon } from '../../shared/components/Icons';
import type {
  PersistedEvent,
  ProjectRecord,
  SystemStatus,
} from '../../shared/ipc/contracts';
import { AntigravityPanel } from './AntigravityPanel';

export type StatusLoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly status: SystemStatus }
  | { readonly kind: 'error'; readonly message: string };

interface MonitoringStageProps {
  readonly statusState: StatusLoadState;
  readonly selectedProject: ProjectRecord | null;
  readonly events: readonly PersistedEvent[];
  readonly onRefreshEvents: () => void;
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
  onRefreshEvents,
}: MonitoringStageProps) {
  return (
    <main className="monitoring-stage" aria-label="Monitoramento de execução">
      <div className="stage-surface">
        <div className="stage-empty-state">
          <div className="stage-empty-header">
            <span className="stage-indicator" aria-hidden="true" />
            <ActivityIcon size={16} />
            <h1 className="stage-title">Sem agentes ativos</h1>
          </div>
          <p className="stage-description">
            Nenhuma execução de harness em andamento. O núcleo de eventos, o
            file watcher e o adaptador Antigravity estão ativos; o fluxograma
            visual entra na Fase 3 — nenhum evento é simulado.
          </p>
        </div>

        {selectedProject && (
          <AntigravityPanel
            project={selectedProject}
            onSynced={onRefreshEvents}
          />
        )}

        {selectedProject && (
          <section className="events-panel" aria-labelledby="events-heading">
            <div className="diagnostics-header">
              <h2 id="events-heading" className="panel-heading">
                Eventos persistidos · {selectedProject.name} ({events.length})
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
                Nenhum evento persistido para este projeto ainda. Crie ou edite
                um arquivo no diretório monitorado para registrar eventos reais.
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
        )}

        <section
          className="diagnostics-panel"
          aria-labelledby="diagnostics-heading"
        >
          <div className="diagnostics-header">
            <h2 id="diagnostics-heading" className="panel-heading">
              Diagnóstico da fundação local
            </h2>
            <span className="phase-tag tabular">Fase 2</span>
          </div>

          {statusState.kind === 'loading' && (
            <p className="diagnostics-message" role="status">
              Consultando runtime local via IPC...
            </p>
          )}

          {statusState.kind === 'error' && (
            <p
              className="diagnostics-message diagnostics-message--error"
              role="alert"
            >
              {statusState.message}
            </p>
          )}

          {statusState.kind === 'ready' && (
            <dl className="diagnostics-grid">
              <div className="diagnostic-cell">
                <dt>Persistência</dt>
                <dd className="tabular">
                  {statusState.status.persistence.engine} (
                  {statusState.status.persistence.journalMode})
                </dd>
              </div>
              <div className="diagnostic-cell">
                <dt>Schema</dt>
                <dd className="tabular">
                  v{statusState.status.persistence.schemaVersion} ·{' '}
                  {statusState.status.persistence.appliedMigrations}{' '}
                  {statusState.status.persistence.appliedMigrations === 1
                    ? 'migração'
                    : 'migrações'}
                </dd>
              </div>
              <div className="diagnostic-cell">
                <dt>IPC</dt>
                <dd>
                  {statusState.status.ipc.contextIsolated &&
                  statusState.status.ipc.sandboxed
                    ? 'Isolado + Sandbox'
                    : 'Não isolado'}
                </dd>
              </div>
              <div className="diagnostic-cell">
                <dt>Runtime</dt>
                <dd className="tabular">
                  Electron {statusState.status.runtime.electron} · Node{' '}
                  {statusState.status.runtime.node}
                </dd>
              </div>
              <div className="diagnostic-cell">
                <dt>Plataforma</dt>
                <dd className="tabular">{statusState.status.platform}</dd>
              </div>
              <div className="diagnostic-cell">
                <dt>Estado do banco</dt>
                <dd>
                  {statusState.status.persistence.healthy
                    ? 'Saudável'
                    : 'Degradado'}
                </dd>
              </div>
            </dl>
          )}
        </section>

        <section className="modules-strip" aria-labelledby="modules-heading">
          <h2 id="modules-heading" className="panel-heading">
            Módulos do monólito ({ARCHITECTURE_MODULES.length})
          </h2>
          <ul className="modules-list">
            {ARCHITECTURE_MODULES.map((mod) => (
              <li key={mod.id} className="module-item">
                <span className="module-name">{mod.name}</span>
                <span
                  className={
                    mod.status === 'planned'
                      ? 'module-badge tabular'
                      : 'module-badge module-badge--active tabular'
                  }
                >
                  {mod.status === 'active-foundation'
                    ? 'Ativo · F0'
                    : mod.status === 'active'
                      ? `Ativo · F${mod.roadmapPhase}`
                      : `Fase ${mod.roadmapPhase}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}

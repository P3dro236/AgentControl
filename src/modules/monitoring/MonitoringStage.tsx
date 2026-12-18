import { ARCHITECTURE_MODULES } from '../../core/domain/modules';
import { ActivityIcon } from '../../shared/components/Icons';
import type { SystemStatus } from '../../shared/ipc/contracts';

export type StatusLoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly status: SystemStatus }
  | { readonly kind: 'error'; readonly message: string };

interface MonitoringStageProps {
  readonly statusState: StatusLoadState;
}

export function MonitoringStage({ statusState }: MonitoringStageProps) {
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
            Nenhuma execução em andamento. A captura real de eventos e a
            projeção do fluxograma iniciam nas Fases 1 a 3 — nenhum evento é
            simulado.
          </p>
        </div>

        <section
          className="diagnostics-panel"
          aria-labelledby="diagnostics-heading"
        >
          <div className="diagnostics-header">
            <h2 id="diagnostics-heading" className="panel-heading">
              Diagnóstico da fundação local
            </h2>
            <span className="phase-tag tabular">Fase 0</span>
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

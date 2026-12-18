import { useEffect, useState } from 'react';
import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import { ChevronDownIcon, LayersIcon } from '../../shared/components/Icons';
import type { GraphLayoutId } from '../../shared/ipc/contracts';
import type { StatusLoadState } from '../monitoring/MonitoringStage';
import { AiSettingsSection } from './AiSettingsSection';
import { CredentialsSection } from './CredentialsSection';

interface DrawerItem {
  readonly id: 'files' | 'context' | 'skills' | 'create-skill' | 'history';
  readonly label: string;
  readonly detail: string;
}

const DRAWER_ITEMS: readonly DrawerItem[] = [
  {
    id: 'files',
    label: 'Arquivos e diffs',
    detail: 'Árvore do projeto, alterações e diff via HEAD.',
  },
  {
    id: 'context',
    label: 'Memória operacional',
    detail: 'Contexto global e por projeto em Markdown.',
  },
  {
    id: 'skills',
    label: 'Skills',
    detail: 'Biblioteca global e por projeto em Markdown.',
  },
  {
    id: 'create-skill',
    label: 'Criar skill (IA)',
    detail: 'Fluxo guiado por descrição e questionário.',
  },
  {
    id: 'history',
    label: 'Histórico e métricas',
    detail: 'Duração, falhas, ferramentas, comparação e relatórios.',
  },
] as const;

const KEYBOARD_SHORTCUTS = [
  { keys: 'Ctrl+B', label: 'Alternar barra de projetos' },
  { keys: 'Ctrl+.', label: 'Alternar configurações' },
  { keys: 'Ctrl+1..6', label: 'Trocar aba do palco' },
  { keys: 'Esc', label: 'Fechar painel ou inspetor' },
] as const;

interface RightDrawerProps {
  readonly open: boolean;
  readonly graphLayout: GraphLayoutId;
  readonly statusState: StatusLoadState;
  readonly diagnosticsOpenSignal?: number;
  readonly onChangeGraphLayout: (layout: GraphLayoutId) => void;
  readonly onOpenModule?: (
    moduleId: 'files' | 'context' | 'skills' | 'create-skill' | 'history',
  ) => void;
}

export function RightDrawer({
  open,
  graphLayout,
  statusState,
  diagnosticsOpenSignal = 0,
  onChangeGraphLayout,
  onOpenModule,
}: RightDrawerProps) {
  const [credentialsVersion, setCredentialsVersion] = useState(0);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  useEffect(() => {
    if (diagnosticsOpenSignal > 0) {
      setDiagnosticsOpen(true);
    }
  }, [diagnosticsOpenSignal]);

  return (
    <aside
      id="workspace-right-drawer"
      className={open ? 'right-drawer right-drawer--open' : 'right-drawer'}
      aria-label="Configurações e atalhos"
      aria-hidden={!open}
      inert={!open}
    >
      <div className="right-drawer-inner">
        <section className="drawer-section">
          <div className="rail-section-header">
            <LayersIcon size={14} />
            <h2 className="panel-heading">Fluxograma</h2>
          </div>
          <p className="drawer-item-detail">Layout padrão do fluxograma</p>
          <fieldset
            className="drawer-layout-fieldset"
            aria-label="Escolher layout do fluxograma nas configurações"
          >
            {GRAPH_LAYOUT_SPECS.map((spec) => {
              const checked = graphLayout === spec.id;
              return (
                <label
                  key={spec.id}
                  className={
                    checked
                      ? 'drawer-layout-card drawer-layout-card--selected'
                      : 'drawer-layout-card'
                  }
                >
                  <input
                    type="radio"
                    name="settings-graph-layout"
                    value={spec.id}
                    checked={checked}
                    onChange={() => onChangeGraphLayout(spec.id)}
                  />
                  <span className="drawer-item-label">{spec.label}</span>
                  <span className="drawer-item-detail">{spec.bestFor}</span>
                </label>
              );
            })}
          </fieldset>
        </section>

        <section className="drawer-section">
          <h2 className="panel-heading">Atalhos rápidos</h2>
          <ul className="drawer-list">
            {DRAWER_ITEMS.map((item) => {
              const content = (
                <>
                  <div className="drawer-item-top">
                    <span className="drawer-item-label">{item.label}</span>
                  </div>
                  <p className="drawer-item-detail">{item.detail}</p>
                </>
              );
              return (
                <li key={item.id} className="drawer-item">
                  {onOpenModule ? (
                    <button
                      type="button"
                      className="drawer-item-btn"
                      onClick={() => onOpenModule(item.id)}
                    >
                      {content}
                    </button>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <AiSettingsSection
          open={open}
          credentialsVersion={credentialsVersion}
        />

        <CredentialsSection
          open={open}
          onChanged={() => setCredentialsVersion((v) => v + 1)}
        />

        <section className="drawer-section">
          <details
            className="drawer-diagnostics"
            open={diagnosticsOpen}
            onToggle={(event) => setDiagnosticsOpen(event.currentTarget.open)}
          >
            <summary className="drawer-diagnostics-summary">
              <span className="panel-heading">Diagnósticos</span>
              <ChevronDownIcon size={14} />
            </summary>

            <div className="drawer-diagnostics-body">
              {statusState.kind === 'loading' && (
                <p className="drawer-item-detail">
                  Consultando runtime local...
                </p>
              )}
              {statusState.kind === 'error' && (
                <p className="drawer-item-detail drawer-diagnostics-error">
                  {statusState.message}
                </p>
              )}
              {statusState.kind === 'ready' && (
                <dl className="drawer-diagnostics-list tabular">
                  <div className="drawer-diagnostics-row">
                    <dt>Persistência</dt>
                    <dd>
                      {statusState.status.persistence.engine} (
                      {statusState.status.persistence.journalMode})
                    </dd>
                  </div>
                  <div className="drawer-diagnostics-row">
                    <dt>Schema</dt>
                    <dd>
                      v{statusState.status.persistence.schemaVersion} ·{' '}
                      {statusState.status.persistence.appliedMigrations}{' '}
                      {statusState.status.persistence.appliedMigrations === 1
                        ? 'migração'
                        : 'migrações'}
                    </dd>
                  </div>
                  <div className="drawer-diagnostics-row">
                    <dt>IPC</dt>
                    <dd>
                      {statusState.status.ipc.contextIsolated &&
                      statusState.status.ipc.sandboxed
                        ? 'Isolado + Sandbox'
                        : 'Não isolado'}
                    </dd>
                  </div>
                  <div className="drawer-diagnostics-row">
                    <dt>Runtime</dt>
                    <dd>
                      Electron {statusState.status.runtime.electron} · Node{' '}
                      {statusState.status.runtime.node}
                    </dd>
                  </div>
                  <div className="drawer-diagnostics-row">
                    <dt>Saúde</dt>
                    <dd>
                      {statusState.status.persistence.healthy
                        ? 'Saudável'
                        : 'Degradado'}
                    </dd>
                  </div>
                </dl>
              )}

              <div className="drawer-shortcuts">
                <span className="drawer-shortcuts-title">Atalhos</span>
                <ul className="drawer-shortcuts-list">
                  {KEYBOARD_SHORTCUTS.map((shortcut) => (
                    <li key={shortcut.keys} className="drawer-shortcut-item">
                      <kbd className="drawer-kbd tabular">{shortcut.keys}</kbd>
                      <span>{shortcut.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </details>
        </section>
      </div>
    </aside>
  );
}

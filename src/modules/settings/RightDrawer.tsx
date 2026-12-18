import { useState } from 'react';
import { ARCHITECTURE_MODULES } from '../../core/domain/modules';
import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import { LayersIcon } from '../../shared/components/Icons';
import type { GraphLayoutId } from '../../shared/ipc/contracts';
import { AiSettingsSection } from './AiSettingsSection';
import { CredentialsSection } from './CredentialsSection';

interface DrawerItem {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly phase: string;
  readonly active?: boolean;
}

const DRAWER_ITEMS: readonly DrawerItem[] = [
  {
    id: 'files',
    label: 'Arquivos e diffs',
    detail: 'Árvore do projeto, alterações harness/fs e diff via HEAD.',
    phase: 'Ativo · F3',
    active: true,
  },
  {
    id: 'context',
    label: 'Memória operacional',
    detail: 'Contexto global e por projeto em Markdown.',
    phase: 'Ativo · F4',
    active: true,
  },
  {
    id: 'skills',
    label: 'Skills',
    detail: 'Biblioteca global e por projeto em Markdown.',
    phase: 'Ativo · F5',
    active: true,
  },
  {
    id: 'create-skill',
    label: 'Criar skill (IA)',
    detail: 'Fluxo guiado por descrição e questionário.',
    phase: 'Ativo · F6',
    active: true,
  },
  {
    id: 'history',
    label: 'Histórico e métricas',
    detail: 'Duração, falhas, ferramentas, comparação e relatórios.',
    phase: 'Ativo · F7',
    active: true,
  },
] as const;

interface RightDrawerProps {
  readonly open: boolean;
  readonly graphLayout: GraphLayoutId;
  readonly onChangeGraphLayout: (layout: GraphLayoutId) => void;
  readonly onOpenModule?: (
    moduleId: 'files' | 'context' | 'skills' | 'create-skill' | 'history',
  ) => void;
}

export function RightDrawer({
  open,
  graphLayout,
  onChangeGraphLayout,
  onOpenModule,
}: RightDrawerProps) {
  const [credentialsVersion, setCredentialsVersion] = useState(0);
  return (
    <aside
      id="workspace-right-drawer"
      className={open ? 'right-drawer right-drawer--open' : 'right-drawer'}
      aria-label="Menu de módulos e configurações"
      aria-hidden={!open}
    >
      <div className="right-drawer-inner">
        <section className="drawer-section">
          <div className="rail-section-header">
            <LayersIcon size={14} />
            <h2 className="panel-heading">Visualização do Fluxograma</h2>
          </div>
          <p className="drawer-item-detail">
            Compare os 3 layouts sobre o mesmo modelo de eventos. A escolha é
            salva localmente em SQLite.
          </p>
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
          <h2 className="panel-heading">
            Módulos ({ARCHITECTURE_MODULES.length})
          </h2>
          <ul className="drawer-list">
            {DRAWER_ITEMS.map((item) => {
              const isActionable =
                onOpenModule &&
                (item.id === 'files' ||
                  item.id === 'context' ||
                  item.id === 'skills' ||
                  item.id === 'create-skill' ||
                  item.id === 'history');
              const content = (
                <>
                  <div className="drawer-item-top">
                    <span className="drawer-item-label">{item.label}</span>
                    <span
                      className={
                        item.active
                          ? 'module-badge module-badge--active tabular'
                          : 'module-badge tabular'
                      }
                    >
                      {item.phase}
                    </span>
                  </div>
                  <p className="drawer-item-detail">{item.detail}</p>
                </>
              );
              return (
                <li key={item.id} className="drawer-item">
                  {isActionable ? (
                    <button
                      type="button"
                      className="drawer-item-btn"
                      onClick={() =>
                        onOpenModule(
                          item.id as
                            | 'files'
                            | 'context'
                            | 'skills'
                            | 'create-skill'
                            | 'history',
                        )
                      }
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
      </div>
    </aside>
  );
}

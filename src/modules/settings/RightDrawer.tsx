import { LayersIcon } from '../../shared/components/Icons';

interface DrawerItem {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly phase: string;
}

const DRAWER_ITEMS: readonly DrawerItem[] = [
  {
    id: 'skills',
    label: 'Skills',
    detail: 'Biblioteca global e por projeto em Markdown.',
    phase: 'Fase 5',
  },
  {
    id: 'context',
    label: 'Arquivos e contexto',
    detail: 'Árvore de arquivos e memória operacional.',
    phase: 'Fase 4',
  },
  {
    id: 'create-skill',
    label: 'Criar skill',
    detail: 'Fluxo guiado por descrição e questionário.',
    phase: 'Fase 6',
  },
  {
    id: 'settings',
    label: 'Configurações',
    detail: 'Adaptadores, layouts de grafo e provedores de IA.',
    phase: 'Fase 2+',
  },
] as const;

interface RightDrawerProps {
  readonly open: boolean;
}

export function RightDrawer({ open }: RightDrawerProps) {
  return (
    <aside
      id="workspace-right-drawer"
      className={open ? 'right-drawer right-drawer--open' : 'right-drawer'}
      aria-label="Menu de módulos"
      aria-hidden={!open}
    >
      <div className="right-drawer-inner">
        <div className="rail-section-header">
          <LayersIcon size={14} />
          <h2 className="panel-heading">Módulos</h2>
        </div>

        <ul className="drawer-list">
          {DRAWER_ITEMS.map((item) => (
            <li key={item.id} className="drawer-item">
              <div className="drawer-item-top">
                <span className="drawer-item-label">{item.label}</span>
                <span className="module-badge tabular">{item.phase}</span>
              </div>
              <p className="drawer-item-detail">{item.detail}</p>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

import { useEffect, useState } from 'react';
import {
  MonitoringStage,
  type StatusLoadState,
} from '../modules/monitoring/MonitoringStage';
import { ProjectsRail } from '../modules/projects/ProjectsRail';
import { RightDrawer } from '../modules/settings/RightDrawer';
import { PanelRightIcon } from '../shared/components/Icons';

export function App() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [statusState, setStatusState] = useState<StatusLoadState>({
    kind: 'loading',
  });

  useEffect(() => {
    let active = true;
    const bridge = window.agentControl;

    if (!bridge) {
      setStatusState({
        kind: 'error',
        message: 'Ponte IPC indisponível fora do runtime Electron.',
      });
      return undefined;
    }

    bridge
      .getSystemStatus()
      .then((result) => {
        if (!active) {
          return;
        }
        if (result.ok) {
          setStatusState({ kind: 'ready', status: result.data });
          return;
        }
        setStatusState({ kind: 'error', message: result.error.message });
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setStatusState({
          kind: 'error',
          message: 'Erro inesperado ao consultar o processo local.',
        });
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-title">Agent Control</span>
          <span className="brand-separator" aria-hidden="true">
            /
          </span>
          <span className="brand-view">Monitoramento</span>
        </div>

        <button
          type="button"
          className="drawer-toggle"
          aria-expanded={drawerOpen}
          aria-controls="workspace-right-drawer"
          onClick={() => setDrawerOpen((current) => !current)}
        >
          <PanelRightIcon size={15} />
          <span>Módulos</span>
        </button>
      </header>

      <div className="workspace-body">
        <ProjectsRail />
        <MonitoringStage statusState={statusState} />
        <RightDrawer open={drawerOpen} />
      </div>
    </div>
  );
}

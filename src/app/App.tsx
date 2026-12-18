import { useCallback, useEffect, useState } from 'react';
import {
  MonitoringStage,
  type StatusLoadState,
} from '../modules/monitoring/MonitoringStage';
import { ProjectsRail } from '../modules/projects/ProjectsRail';
import { RightDrawer } from '../modules/settings/RightDrawer';
import { PanelRightIcon } from '../shared/components/Icons';
import type {
  PersistedEvent,
  ProjectRecord,
  SessionRecord,
} from '../shared/ipc/contracts';

export function App() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [statusState, setStatusState] = useState<StatusLoadState>({
    kind: 'loading',
  });
  const [projects, setProjects] = useState<readonly ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [sessions, setSessions] = useState<readonly SessionRecord[]>([]);
  const [events, setEvents] = useState<readonly PersistedEvent[]>([]);
  const [projectError, setProjectError] = useState<string | null>(null);

  const loadProjectDetails = useCallback(async (projectId: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }

    const [sessionsRes, eventsRes] = await Promise.all([
      bridge.listSessions({ projectId }),
      bridge.queryEvents({ projectId, limit: 100 }),
    ]);

    if (sessionsRes.ok) {
      setSessions(sessionsRes.data);
    }
    if (eventsRes.ok) {
      setEvents(eventsRes.data);
    }
  }, []);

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

    bridge
      .listProjects()
      .then((result) => {
        if (!active || !result.ok) {
          return;
        }
        setProjects(result.data);
        const first = result.data[0];
        if (first) {
          setSelectedProjectId((current) => current ?? first.id);
        }
      })
      .catch(() => {
        if (active) {
          setProjectError('Erro ao carregar projetos registrados.');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedProjectId) {
      setSessions([]);
      setEvents([]);
      return;
    }
    void loadProjectDetails(selectedProjectId);
  }, [selectedProjectId, loadProjectDetails]);

  const registerPath = useCallback(async (rootPath: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    setProjectError(null);
    const result = await bridge.registerProject({ rootPath });
    if (!result.ok) {
      setProjectError(result.error.message);
      return;
    }
    const { project } = result.data;
    setProjects((prev) =>
      prev.some((item) => item.id === project.id) ? prev : [project, ...prev],
    );
    setSelectedProjectId(project.id);
  }, []);

  const handlePickProject = useCallback(async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    setProjectError(null);
    const picked = await bridge.pickDirectory();
    if (!picked.ok) {
      setProjectError(picked.error.message);
      return;
    }
    if (!picked.data.canceled && picked.data.directoryPath) {
      await registerPath(picked.data.directoryPath);
    }
  }, [registerPath]);

  const selectedProject =
    projects.find((item) => item.id === selectedProjectId) ?? null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-title">Agent Control</span>
          <span className="brand-separator" aria-hidden="true">
            /
          </span>
          <span className="brand-view">
            {selectedProject ? selectedProject.name : 'Monitoramento'}
          </span>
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
        <ProjectsRail
          projects={projects}
          selectedProjectId={selectedProjectId}
          sessions={sessions}
          errorMessage={projectError}
          onSelectProject={setSelectedProjectId}
          onPickProject={() => void handlePickProject()}
          onRegisterProjectPath={(path) => void registerPath(path)}
        />
        <MonitoringStage
          statusState={statusState}
          selectedProject={selectedProject}
          events={events}
          onRefreshEvents={() => {
            if (selectedProjectId) {
              void loadProjectDetails(selectedProjectId);
            }
          }}
        />
        <RightDrawer open={drawerOpen} />
      </div>
    </div>
  );
}

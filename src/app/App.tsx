import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MonitoringStage,
  type StatusLoadState,
  type WorkspaceTab,
} from '../modules/monitoring/MonitoringStage';
import { ProjectsRail } from '../modules/projects/ProjectsRail';
import { RightDrawer } from '../modules/settings/RightDrawer';
import { PanelRightIcon } from '../shared/components/Icons';
import type {
  GraphLayoutId,
  PersistedEvent,
  ProjectRecord,
  SessionGraphModel,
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
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [events, setEvents] = useState<readonly PersistedEvent[]>([]);
  const [graph, setGraph] = useState<SessionGraphModel | null>(null);
  const [graphLoading, setGraphLoading] = useState(false);
  const [graphLayout, setGraphLayout] = useState<GraphLayoutId>('hierarchy');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('graph');
  const [focusedDiffPath, setFocusedDiffPath] = useState<string | null>(null);
  const [openCreateSkillSignal, setOpenCreateSkillSignal] = useState(0);
  const [projectError, setProjectError] = useState<string | null>(null);

  const detailsRequestIdRef = useRef(0);
  const graphRequestIdRef = useRef(0);
  const manualEmptySessionRef = useRef(false);
  const layoutModifiedByUserRef = useRef(false);

  const loadSessionGraph = useCallback(
    async (projectId: string, sessionId: string) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      const reqId = graphRequestIdRef.current + 1;
      graphRequestIdRef.current = reqId;
      setGraphLoading(true);
      try {
        const res = await bridge.getSessionGraph({ projectId, sessionId });
        if (graphRequestIdRef.current !== reqId) {
          return;
        }
        if (res.ok) {
          setGraph(res.data);
        } else {
          setGraph(null);
          setProjectError(res.error.message);
        }
      } catch {
        if (graphRequestIdRef.current === reqId) {
          setGraph(null);
          setProjectError('Erro inesperado ao projetar fluxograma da sessão.');
        }
      } finally {
        if (graphRequestIdRef.current === reqId) {
          setGraphLoading(false);
        }
      }
    },
    [],
  );

  const loadProjectDetails = useCallback(async (projectId: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }

    const requestId = detailsRequestIdRef.current + 1;
    detailsRequestIdRef.current = requestId;

    try {
      const [sessionsRes, eventsRes] = await Promise.all([
        bridge.listSessions({ projectId }),
        bridge.queryEvents({ projectId, limit: 100 }),
      ]);

      if (detailsRequestIdRef.current !== requestId) {
        return;
      }

      if (sessionsRes.ok) {
        const nextSessions = sessionsRes.data;
        setSessions(nextSessions);
        if (!manualEmptySessionRef.current) {
          setSelectedSessionId((current) => {
            if (current && nextSessions.some((s) => s.id === current)) {
              return current;
            }
            const running = nextSessions.find((s) => s.status === 'running');
            return running?.id ?? nextSessions[0]?.id ?? null;
          });
        }
      } else {
        setSessions([]);
        setSelectedSessionId(null);
        setProjectError(sessionsRes.error.message);
      }

      if (eventsRes.ok) {
        setEvents(eventsRes.data);
      } else {
        setEvents([]);
        setProjectError(eventsRes.error.message);
      }
    } catch {
      if (detailsRequestIdRef.current !== requestId) {
        return;
      }
      setSessions([]);
      setSelectedSessionId(null);
      setEvents([]);
      setProjectError('Erro inesperado ao consultar sessões e eventos.');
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
      .getGraphLayout()
      .then((result) => {
        if (active && result.ok && !layoutModifiedByUserRef.current) {
          setGraphLayout(result.data.layout);
        }
      })
      .catch(() => {
        // Mantém layout padrão em caso de falha na leitura da preferência.
      });

    bridge
      .listProjects()
      .then((result) => {
        if (!active) {
          return;
        }
        if (!result.ok) {
          setProjectError(result.error.message);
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
    manualEmptySessionRef.current = false;
    setSelectedSessionId(null);
    setGraph(null);
    setGraphLoading(false);
    setFocusedDiffPath(null);
    graphRequestIdRef.current += 1;

    if (!selectedProjectId) {
      detailsRequestIdRef.current += 1;
      setSessions([]);
      setEvents([]);
      return;
    }
    setProjectError(null);
    void loadProjectDetails(selectedProjectId);
  }, [selectedProjectId, loadProjectDetails]);

  useEffect(() => {
    if (!selectedProjectId || !selectedSessionId) {
      graphRequestIdRef.current += 1;
      setGraph(null);
      setGraphLoading(false);
      return;
    }
    void loadSessionGraph(selectedProjectId, selectedSessionId);
  }, [selectedProjectId, selectedSessionId, loadSessionGraph]);

  const handleSelectSession = useCallback((sessionId: string | null) => {
    manualEmptySessionRef.current = sessionId === null;
    setSelectedSessionId(sessionId);
  }, []);

  const handleChangeGraphLayout = useCallback(async (layout: GraphLayoutId) => {
    layoutModifiedByUserRef.current = true;
    setGraphLayout(layout);
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    try {
      const result = await bridge.setGraphLayout({ layout });
      if (!result.ok) {
        setProjectError(result.error.message);
      }
    } catch {
      setProjectError('Não foi possível persistir o layout do fluxograma.');
    }
  }, []);

  const handleOpenFileDiff = useCallback((relativePath: string) => {
    setFocusedDiffPath(relativePath);
    setActiveTab('files');
  }, []);

  const handleProjectUpdated = useCallback((updated: ProjectRecord) => {
    setProjects((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
  }, []);

  const handleOpenDrawerModule = useCallback(
    (moduleId: 'files' | 'context' | 'skills' | 'create-skill' | 'history') => {
      setActiveTab(
        moduleId === 'context'
          ? 'memory'
          : moduleId === 'skills' || moduleId === 'create-skill'
            ? 'skills'
            : moduleId === 'history'
              ? 'history'
              : 'files',
      );
      if (moduleId === 'create-skill') {
        setOpenCreateSkillSignal((n) => n + 1);
      }
      setDrawerOpen(false);
    },
    [],
  );

  const handleInspectSessionInGraph = useCallback(
    (sessionId: string) => {
      handleSelectSession(sessionId);
      setActiveTab('graph');
    },
    [handleSelectSession],
  );

  const handleSessionDeleted = useCallback(
    (sessionId: string) => {
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setSelectedSessionId((current) => {
        if (current === sessionId) {
          setGraph(null);
          return null;
        }
        return current;
      });
      if (selectedProjectId) {
        void loadProjectDetails(selectedProjectId);
      }
    },
    [selectedProjectId, loadProjectDetails],
  );

  const registerPath = useCallback(
    async (rootPath: string): Promise<boolean> => {
      const bridge = window.agentControl;
      if (!bridge) {
        return false;
      }
      setProjectError(null);
      try {
        const result = await bridge.registerProject({ rootPath });
        if (!result.ok) {
          setProjectError(result.error.message);
          return false;
        }
        const { project } = result.data;
        setProjects((prev) =>
          prev.some((item) => item.id === project.id)
            ? prev
            : [project, ...prev],
        );
        setSelectedProjectId(project.id);
        return true;
      } catch {
        setProjectError('Erro inesperado ao registrar projeto.');
        return false;
      }
    },
    [],
  );

  const handlePickProject = useCallback(async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    setProjectError(null);
    try {
      const picked = await bridge.pickDirectory();
      if (!picked.ok) {
        setProjectError(picked.error.message);
        return;
      }
      if (!picked.data.canceled && picked.data.directoryPath) {
        await registerPath(picked.data.directoryPath);
      }
    } catch {
      setProjectError('Erro inesperado ao selecionar diretório.');
    }
  }, [registerPath]);

  const handleRefresh = useCallback(() => {
    if (!selectedProjectId) {
      return;
    }
    void loadProjectDetails(selectedProjectId);
    if (selectedSessionId) {
      void loadSessionGraph(selectedProjectId, selectedSessionId);
    }
  }, [
    selectedProjectId,
    selectedSessionId,
    loadProjectDetails,
    loadSessionGraph,
  ]);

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
          selectedSessionId={selectedSessionId}
          errorMessage={projectError}
          onSelectProject={setSelectedProjectId}
          onSelectSession={handleSelectSession}
          onPickProject={() => void handlePickProject()}
          onRegisterProjectPath={registerPath}
        />
        <MonitoringStage
          statusState={statusState}
          selectedProject={selectedProject}
          events={events}
          graph={graph}
          graphLoading={graphLoading}
          graphLayout={graphLayout}
          activeTab={activeTab}
          focusedDiffPath={focusedDiffPath}
          openCreateSkillSignal={openCreateSkillSignal}
          onChangeTab={setActiveTab}
          onChangeGraphLayout={(layout) => void handleChangeGraphLayout(layout)}
          onOpenFileDiff={handleOpenFileDiff}
          onRefreshEvents={handleRefresh}
          onClearSession={() => handleSelectSession(null)}
          onProjectUpdated={handleProjectUpdated}
          onInspectSessionInGraph={handleInspectSessionInGraph}
          onSessionDeleted={handleSessionDeleted}
        />
        <RightDrawer
          open={drawerOpen}
          graphLayout={graphLayout}
          onChangeGraphLayout={(layout) => void handleChangeGraphLayout(layout)}
          onOpenModule={handleOpenDrawerModule}
        />
      </div>
    </div>
  );
}

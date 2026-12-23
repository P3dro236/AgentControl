import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  APP_LOCALE_STORAGE_KEY,
  type AppLocaleId,
  parseAppLocale,
} from '../core/domain/locale';
import { parseTurnSessionId } from '../core/domain/session-turns';
import { APP_THEME_STORAGE_KEY, parseAppTheme } from '../core/domain/theme';
import {
  MonitoringStage,
  type StatusLoadState,
  type WorkspaceTab,
} from '../modules/monitoring/MonitoringStage';
import { ProjectsRail } from '../modules/projects/ProjectsRail';
import {
  type OptionsCategory,
  OptionsView,
} from '../modules/settings/OptionsView';
import { SettingsIcon } from '../shared/components/Icons';
import {
  PanelResizeHandle,
  useResizableWidth,
} from '../shared/components/PanelResizeHandle';
import { LocaleProvider, translate } from '../shared/i18n';
import type {
  AppThemeId,
  GraphLayoutId,
  IntegrationHarnessId,
  PersistedEvent,
  ProjectRecord,
  SessionGraphModel,
  SessionRecord,
} from '../shared/ipc/contracts';
import { useLiveCaptureSync } from './useLiveCaptureSync';

const RAIL_STORAGE_KEY = 'agent-control:rail-open';
const RAIL_WIDTH_STORAGE_KEY = 'agent-control:rail-width';
const DEFAULT_RAIL_WIDTH_PX = 248;
const MIN_RAIL_WIDTH_PX = 180;
const MAX_RAIL_WIDTH_PX = 480;
const NARROW_VIEWPORT_PX = 960;
const TAB_ORDER: readonly WorkspaceTab[] = [
  'graph',
  'files',
  'memory',
  'skills',
  'history',
  'usage',
  'integration',
];

function readInitialRailOpen(): boolean {
  if (
    typeof window !== 'undefined' &&
    window.innerWidth > 0 &&
    window.innerWidth < NARROW_VIEWPORT_PX
  ) {
    return false;
  }
  try {
    const stored = window.localStorage.getItem(RAIL_STORAGE_KEY);
    if (stored === 'false') {
      return false;
    }
    if (stored === 'true') {
      return true;
    }
  } catch {
    // Ignora indisponibilidade de localStorage em ambientes restritos.
  }
  return true;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target instanceof HTMLElement && target.isContentEditable;
}

function readStoredTheme(): AppThemeId {
  try {
    return parseAppTheme(window.localStorage.getItem(APP_THEME_STORAGE_KEY));
  } catch {
    return parseAppTheme(undefined);
  }
}

function writeStoredTheme(theme: AppThemeId): void {
  try {
    window.localStorage.setItem(APP_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignora bloqueio de localStorage em ambientes restritos.
  }
}

function applyThemeToDocument(theme: AppThemeId): void {
  const root = document.documentElement;
  if (root.dataset.theme === theme) {
    return;
  }
  root.classList.add('theme-switching');
  root.dataset.theme = theme;
  // A leitura força o recálculo das cores enquanto as transições estão desligadas.
  void root.offsetHeight;
  root.classList.remove('theme-switching');
}

function readStoredLocale(): AppLocaleId {
  try {
    return parseAppLocale(window.localStorage.getItem(APP_LOCALE_STORAGE_KEY));
  } catch {
    return parseAppLocale(undefined);
  }
}

function writeStoredLocale(locale: AppLocaleId): void {
  try {
    window.localStorage.setItem(APP_LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignora bloqueio de localStorage em ambientes restritos.
  }
}

const DEFAULT_CAPTURE_HARNESS: IntegrationHarnessId = 'antigravity';

export function App() {
  const [railOpen, setRailOpen] = useState<boolean>(readInitialRailOpen);
  const [rightSidebarWidth, setRightSidebarWidth] = useState(0);
  const railResize = useResizableWidth({
    storageKey: RAIL_WIDTH_STORAGE_KEY,
    defaultWidth: DEFAULT_RAIL_WIDTH_PX,
    minWidth: MIN_RAIL_WIDTH_PX,
    maxWidth: MAX_RAIL_WIDTH_PX,
    reservedWidth: rightSidebarWidth,
  });
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [optionsCategory, setOptionsCategory] =
    useState<OptionsCategory>('capture');
  const [optionsOpenSignal, setOptionsOpenSignal] = useState(0);
  const [integrationVersion, setIntegrationVersion] = useState(0);
  const [captureHarnessChoices, setCaptureHarnessChoices] = useState<
    Readonly<Record<string, IntegrationHarnessId>>
  >({});
  const [statusState, setStatusState] = useState<StatusLoadState>({
    kind: 'loading',
  });
  const [projects, setProjects] = useState<readonly ProjectRecord[]>([]);
  const [projectsState, setProjectsState] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [detailsLoadedProjectId, setDetailsLoadedProjectId] = useState<
    string | null
  >(null);
  const [sessions, setSessions] = useState<readonly SessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [events, setEvents] = useState<readonly PersistedEvent[]>([]);
  const [graph, setGraph] = useState<SessionGraphModel | null>(null);
  const [graphLoading, setGraphLoading] = useState(false);
  const [graphLayout, setGraphLayout] = useState<GraphLayoutId>('hierarchy');
  const [theme, setTheme] = useState<AppThemeId>(readStoredTheme);
  const [locale, setLocale] = useState<AppLocaleId>(readStoredLocale);
  const [localeVersion, setLocaleVersion] = useState(0);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('graph');
  const [focusedDiffPath, setFocusedDiffPath] = useState<string | null>(null);
  const [openCreateSkillSignal, setOpenCreateSkillSignal] = useState(0);
  const [projectError, setProjectError] = useState<string | null>(null);

  const detailsRequestIdRef = useRef(0);
  const graphRequestIdRef = useRef(0);
  const manualEmptySessionRef = useRef(false);
  const pinnedHistorySessionIdRef = useRef<string | null>(null);
  /** Conversa a abrir assim que a troca de projeto terminar. */
  const pendingConversationRef = useRef<string | null>(null);
  const layoutModifiedByUserRef = useRef(false);
  const themeModifiedByUserRef = useRef(false);
  const themeRequestIdRef = useRef(0);
  const localeModifiedByUserRef = useRef(false);
  const localeRequestIdRef = useRef(0);
  const localeRef = useRef<AppLocaleId>(locale);
  localeRef.current = locale;
  const selectedSessionIdRef = useRef<string | null>(null);
  const selectedProjectIdRef = useRef<string | null>(null);
  const optionsToggleRef = useRef<HTMLButtonElement>(null);
  selectedSessionIdRef.current = selectedSessionId;
  selectedProjectIdRef.current = selectedProjectId;

  const openOptions = useCallback((category?: OptionsCategory) => {
    setOptionsOpen(true);
    if (category) {
      setOptionsCategory(category);
      setOptionsOpenSignal((n) => n + 1);
    }
  }, []);

  const closeOptions = useCallback(() => {
    setOptionsOpen(false);
    queueMicrotask(() => {
      optionsToggleRef.current?.focus();
    });
  }, []);

  const toggleOptions = useCallback(() => {
    setOptionsOpen((current) => {
      const next = !current;
      if (!next) {
        queueMicrotask(() => {
          optionsToggleRef.current?.focus();
        });
      }
      return next;
    });
  }, []);

  const toggleRail = useCallback(() => {
    setRailOpen((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(RAIL_STORAGE_KEY, String(next));
      } catch {
        // Ignora falha de persistência local.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 0 && window.innerWidth < NARROW_VIEWPORT_PX) {
        setRailOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Capture-phase Escape garante que Opções feche antes de outros painéis (ex.: GraphInspectorPanel).
  useEffect(() => {
    if (!optionsOpen) {
      return undefined;
    }
    const handleEscapeCapture = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      closeOptions();
    };
    window.addEventListener('keydown', handleEscapeCapture, true);
    return () =>
      window.removeEventListener('keydown', handleEscapeCapture, true);
  }, [optionsOpen, closeOptions]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) {
        return;
      }

      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey
      ) {
        const key = event.key.toLowerCase();
        if (key === '.' || key === ',') {
          event.preventDefault();
          toggleOptions();
          return;
        }
        if (optionsOpen) {
          return;
        }
        if (key === 'b') {
          event.preventDefault();
          toggleRail();
          return;
        }
        const tabIndex = Number(event.key) - 1;
        if (
          event.key >= '1' &&
          event.key <= String(TAB_ORDER.length) &&
          tabIndex >= 0 &&
          tabIndex < TAB_ORDER.length
        ) {
          event.preventDefault();
          const nextTab = TAB_ORDER[tabIndex];
          if (nextTab) {
            setActiveTab(nextTab);
            if (nextTab !== 'files') {
              setFocusedDiffPath(null);
            }
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [optionsOpen, toggleOptions, toggleRail]);

  const loadSessionGraph = useCallback(
    async (
      projectId: string,
      sessionId: string,
      options?: { readonly silent?: boolean },
    ) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      const reqId = graphRequestIdRef.current + 1;
      graphRequestIdRef.current = reqId;
      if (!options?.silent) {
        setGraphLoading(true);
      }
      try {
        const res = await bridge.getSessionGraph({ projectId, sessionId });
        if (graphRequestIdRef.current !== reqId) {
          return;
        }
        if (res.ok) {
          setGraph(res.data);
          setProjectError(null);
          if (
            res.data === null &&
            pinnedHistorySessionIdRef.current === sessionId
          ) {
            pinnedHistorySessionIdRef.current = null;
          }
        } else {
          if (pinnedHistorySessionIdRef.current === sessionId) {
            pinnedHistorySessionIdRef.current = null;
          }
          setGraph(null);
          setProjectError(res.error.message);
        }
      } catch {
        if (graphRequestIdRef.current === reqId) {
          if (pinnedHistorySessionIdRef.current === sessionId) {
            pinnedHistorySessionIdRef.current = null;
          }
          setGraph(null);
          setProjectError(translate(localeRef.current, 'shell.errorLoadGraph'));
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

      if (sessionsRes.ok && eventsRes.ok) {
        setProjectError(null);
      }
      if (sessionsRes.ok) {
        const nextSessions = sessionsRes.data;
        setSessions(nextSessions);
        if (
          nextSessions.length > 0 &&
          !selectedSessionIdRef.current &&
          !manualEmptySessionRef.current
        ) {
          // A primeira sessão será escolhida abaixo; evita um quadro de estado vazio antes do grafo.
          setGraphLoading(true);
        }
        if (!manualEmptySessionRef.current) {
          setSelectedSessionId((current) => {
            if (
              current &&
              (nextSessions.some((s) => s.id === current) ||
                pinnedHistorySessionIdRef.current === current)
            ) {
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
      setProjectError(translate(localeRef.current, 'shell.errorLoadSessions'));
    }
    setDetailsLoadedProjectId(projectId);
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    let active = true;
    const bridge = window.agentControl;

    if (!bridge) {
      setStatusState({
        kind: 'error',
        message: translate(localeRef.current, 'shell.errorIpcUnavailable'),
      });
      setProjectsState('error');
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
          message: translate(localeRef.current, 'shell.errorLoadStatus'),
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
      .getTheme()
      .then((result) => {
        if (active && result.ok && !themeModifiedByUserRef.current) {
          const nextTheme = parseAppTheme(result.data.theme);
          setTheme(nextTheme);
          writeStoredTheme(nextTheme);
        }
      })
      .catch(() => {
        // Mantém tema local em caso de falha na leitura da preferência.
      });

    bridge
      .getLocale?.()
      .then((result) => {
        if (active && result.ok && !localeModifiedByUserRef.current) {
          const nextLocale = parseAppLocale(result.data.locale);
          setLocale(nextLocale);
          writeStoredLocale(nextLocale);
          setLocaleVersion((v) => v + 1);
        }
      })
      .catch(() => {
        // Mantém idioma local em caso de falha na leitura da preferência.
      });

    bridge
      .listProjects()
      .then((result) => {
        if (!active) {
          return;
        }
        if (!result.ok) {
          setProjectsState('error');
          setProjectError(result.error.message);
          return;
        }
        setProjectsState('ready');
        setProjects(result.data);
        const first = result.data[0];
        if (first) {
          setSelectedProjectId((current) => current ?? first.id);
        }
      })
      .catch(() => {
        if (active) {
          setProjectsState('error');
          setProjectError(
            translate(localeRef.current, 'shell.errorLoadProjects'),
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const pendingConversation = pendingConversationRef.current;
    pendingConversationRef.current = null;
    manualEmptySessionRef.current = false;
    pinnedHistorySessionIdRef.current = pendingConversation;
    setSelectedSessionId(pendingConversation);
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

  const handleSelectProject = useCallback((projectId: string | null) => {
    if (projectId === selectedProjectIdRef.current) {
      return;
    }
    manualEmptySessionRef.current = false;
    pinnedHistorySessionIdRef.current = null;
    setSelectedSessionId(null);
    setFocusedDiffPath(null);
    setGraph(null);
    setGraphLoading(false);
    graphRequestIdRef.current += 1;
    setDetailsLoadedProjectId(null);
    setSelectedProjectId(projectId);
  }, []);

  const handleSelectSession = useCallback((sessionId: string | null) => {
    manualEmptySessionRef.current = sessionId === null;
    pinnedHistorySessionIdRef.current = null;
    setFocusedDiffPath(null);
    setSelectedSessionId(sessionId);
  }, []);

  const handleChangeTab = useCallback((tab: WorkspaceTab) => {
    setActiveTab(tab);
    if (tab !== 'files') {
      setFocusedDiffPath(null);
    }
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
      } else {
        setProjectError(null);
      }
    } catch {
      setProjectError(translate(localeRef.current, 'shell.errorPersistLayout'));
    }
  }, []);

  const handleChangeTheme = useCallback(async (nextTheme: AppThemeId) => {
    const reqId = themeRequestIdRef.current + 1;
    themeRequestIdRef.current = reqId;
    themeModifiedByUserRef.current = true;
    setTheme(nextTheme);
    writeStoredTheme(nextTheme);
    applyThemeToDocument(nextTheme);
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    try {
      const result = await bridge.setTheme({ theme: nextTheme });
      if (themeRequestIdRef.current !== reqId) {
        return;
      }
      if (!result.ok) {
        setProjectError(result.error.message);
      }
    } catch {
      if (themeRequestIdRef.current === reqId) {
        setProjectError(
          translate(localeRef.current, 'shell.errorPersistTheme'),
        );
      }
    }
  }, []);

  const handleChangeLocale = useCallback(
    async (nextLocale: AppLocaleId) => {
      const previousLocale = localeRef.current;
      const reqId = localeRequestIdRef.current + 1;
      localeRequestIdRef.current = reqId;
      localeModifiedByUserRef.current = true;
      const revertLocale = () => {
        setLocale(previousLocale);
        localeRef.current = previousLocale;
        writeStoredLocale(previousLocale);
        document.documentElement.lang = previousLocale;
      };
      setLocale(nextLocale);
      localeRef.current = nextLocale;
      writeStoredLocale(nextLocale);
      document.documentElement.lang = nextLocale;
      const bridge = window.agentControl;
      if (!bridge?.setLocale) {
        setLocaleVersion((v) => v + 1);
        return;
      }
      try {
        const result = await bridge.setLocale({ locale: nextLocale });
        if (localeRequestIdRef.current !== reqId) {
          return;
        }
        if (!result.ok) {
          revertLocale();
          setProjectError(result.error.message);
          return;
        }
        setLocaleVersion((v) => v + 1);
        if (selectedProjectIdRef.current && selectedSessionIdRef.current) {
          void loadSessionGraph(
            selectedProjectIdRef.current,
            selectedSessionIdRef.current,
            { silent: true },
          );
        }
      } catch {
        if (localeRequestIdRef.current === reqId) {
          revertLocale();
          setProjectError(
            translate(previousLocale, 'shell.errorPersistLocale'),
          );
        }
      }
    },
    [loadSessionGraph],
  );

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
      const targetTab: WorkspaceTab =
        moduleId === 'context'
          ? 'memory'
          : moduleId === 'skills' || moduleId === 'create-skill'
            ? 'skills'
            : moduleId === 'history'
              ? 'history'
              : 'files';
      setActiveTab(targetTab);
      setFocusedDiffPath(null);
      if (moduleId === 'create-skill') {
        setOpenCreateSkillSignal((n) => n + 1);
      }
      setOptionsOpen(false);
      queueMicrotask(() => {
        document.getElementById(`stage-tab-${targetTab}`)?.focus();
      });
    },
    [],
  );

  const handleInspectSessionInGraph = useCallback(
    (sessionId: string) => {
      const resolvedId =
        sessions.find(
          (item) =>
            item.id === sessionId ||
            parseTurnSessionId(item.id)?.baseSessionId === sessionId,
        )?.id ?? sessionId;
      manualEmptySessionRef.current = false;
      pinnedHistorySessionIdRef.current = sessions.some(
        (item) => item.id === resolvedId,
      )
        ? null
        : resolvedId;
      setSelectedSessionId(resolvedId);
      setFocusedDiffPath(null);
      setActiveTab('graph');
    },
    [sessions],
  );

  const handleOpenConversation = useCallback(
    (projectId: string, sessionId: string) => {
      if (projectId !== selectedProjectIdRef.current) {
        pendingConversationRef.current = sessionId;
        handleSelectProject(projectId);
      } else {
        manualEmptySessionRef.current = false;
        // A barra lateral lista os pedidos; a conversa inteira fica fixada fora dela.
        pinnedHistorySessionIdRef.current = sessionId;
        setSelectedSessionId(sessionId);
      }
      setFocusedDiffPath(null);
      setActiveTab('graph');
    },
    [handleSelectProject],
  );

  const handleSessionDeleted = useCallback(
    (sessionId: string) => {
      const matchesDeleted = (candidateId: string): boolean =>
        candidateId === sessionId ||
        parseTurnSessionId(candidateId)?.baseSessionId === sessionId;
      if (pinnedHistorySessionIdRef.current) {
        const pinnedId = pinnedHistorySessionIdRef.current;
        if (matchesDeleted(pinnedId)) {
          pinnedHistorySessionIdRef.current = null;
        } else if (selectedProjectId) {
          // Recarrega silenciosamente caso exclusão em cascata tenha removido o subagente fixado.
          void loadSessionGraph(selectedProjectId, pinnedId, { silent: true });
        }
      }
      setSessions((prev) => prev.filter((s) => !matchesDeleted(s.id)));
      setSelectedSessionId((current) =>
        current && matchesDeleted(current) ? null : current,
      );
      if (selectedProjectId) {
        void loadProjectDetails(selectedProjectId);
      }
    },
    [selectedProjectId, loadProjectDetails, loadSessionGraph],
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
        handleSelectProject(project.id);
        return true;
      } catch {
        setProjectError(
          translate(localeRef.current, 'shell.errorRegisterProject'),
        );
        return false;
      }
    },
    [handleSelectProject],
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
      setProjectError(translate(localeRef.current, 'shell.errorPickDirectory'));
    }
  }, [registerPath]);

  const handleLiveSynced = useCallback(
    (projectId: string) => {
      // Uma resposta atrasada de outro projeto não pode substituir os dados do atual.
      if (projectId !== selectedProjectIdRef.current) {
        return;
      }
      void loadProjectDetails(projectId);
      if (selectedSessionIdRef.current) {
        void loadSessionGraph(projectId, selectedSessionIdRef.current, {
          silent: true,
        });
      }
    },
    [loadProjectDetails, loadSessionGraph],
  );

  const liveSync = useLiveCaptureSync({
    projectId: selectedProjectId,
    onSynced: handleLiveSynced,
  });

  const chosenHarness = selectedProjectId
    ? captureHarnessChoices[selectedProjectId]
    : undefined;
  const captureHarness =
    chosenHarness ?? liveSync.harnesses[0] ?? DEFAULT_CAPTURE_HARNESS;
  const captureHarnessReady =
    chosenHarness !== undefined || liveSync.harnessesReady;

  const handleCaptureHarnessChange = useCallback(
    (harness: IntegrationHarnessId) => {
      if (selectedProjectId) {
        setCaptureHarnessChoices((current) => ({
          ...current,
          [selectedProjectId]: harness,
        }));
      }
    },
    [selectedProjectId],
  );

  const handleIntegrationChanged = useCallback(() => {
    // Mantém à vista a integração que acabou de mudar, mesmo ao desativá-la.
    handleCaptureHarnessChange(captureHarness);
    setIntegrationVersion((n) => n + 1);
    liveSync.refreshIntegration();
  }, [liveSync, captureHarness, handleCaptureHarnessChange]);

  const handleProjectRelocated = useCallback(
    (updated: ProjectRecord, mergedProjectId?: string) => {
      setProjects((prev) =>
        prev
          .filter((item) => item.id !== mergedProjectId)
          .map((item) => (item.id === updated.id ? updated : item)),
      );
      if (updated.id === selectedProjectIdRef.current) {
        handleIntegrationChanged();
        handleLiveSynced(updated.id);
      }
    },
    [handleIntegrationChanged, handleLiveSynced],
  );

  const handleLiveSyncClick = useCallback(() => {
    if (liveSync.state === 'manual') {
      openOptions('capture');
    } else {
      liveSync.togglePause();
    }
  }, [liveSync, openOptions]);

  const handleRefresh = useCallback(() => {
    setProjectError(null);
    liveSync.refreshIntegration();
    if (!selectedProjectId) {
      return;
    }
    void loadProjectDetails(selectedProjectId);
    if (selectedSessionId) {
      void loadSessionGraph(selectedProjectId, selectedSessionId);
    }
  }, [
    liveSync,
    selectedProjectId,
    selectedSessionId,
    loadProjectDetails,
    loadSessionGraph,
  ]);

  const graphPending =
    graphLoading ||
    projectsState === 'loading' ||
    (selectedProjectId !== null &&
      detailsLoadedProjectId !== selectedProjectId);
  const selectedProject =
    projects.find((item) => item.id === selectedProjectId) ?? null;

  return (
    <LocaleProvider locale={locale}>
      <div className="app-shell">
        <div
          className="workspace-body"
          style={{ '--rail-width': `${railResize.width}px` } as CSSProperties}
          aria-hidden={optionsOpen}
          inert={optionsOpen}
        >
          <ProjectsRail
            open={railOpen}
            resizing={railResize.isResizing}
            projects={projects}
            selectedProjectId={selectedProjectId}
            sessions={sessions}
            selectedSessionId={selectedSessionId}
            errorMessage={projectError}
            onSelectProject={handleSelectProject}
            onSelectSession={handleSelectSession}
            onPickProject={() => void handlePickProject()}
            onRegisterProjectPath={registerPath}
          />
          {railOpen && (
            <PanelResizeHandle
              side="left"
              label={translate(locale, 'shell.resizeLeftRail')}
              width={railResize.width}
              minWidth={railResize.minWidth}
              maxWidth={railResize.maxWidth}
              isResizing={railResize.isResizing}
              onStartResize={() => railResize.setIsResizing(true)}
              onResize={railResize.setWidth}
              onEndResize={(finalWidth) => {
                railResize.setIsResizing(false);
                railResize.commitWidth(finalWidth);
              }}
              onReset={railResize.resetWidth}
            />
          )}
          <MonitoringStage
            railOpen={railOpen}
            leftSidebarWidth={railOpen ? railResize.width : 0}
            liveSyncState={liveSync.state}
            liveSyncPaused={liveSync.paused}
            selectedProject={selectedProject}
            events={events}
            graph={graph}
            graphLoading={graphPending}
            graphLayout={graphLayout}
            activeTab={activeTab}
            focusedDiffPath={focusedDiffPath}
            openCreateSkillSignal={openCreateSkillSignal}
            integrationVersion={integrationVersion}
            captureHarness={captureHarness}
            captureHarnessReady={captureHarnessReady}
            onCaptureHarnessChange={handleCaptureHarnessChange}
            onProjectRelocated={handleProjectRelocated}
            localeVersion={localeVersion}
            optionsOpen={optionsOpen}
            onToggleRail={toggleRail}
            onRightSidebarWidthChange={setRightSidebarWidth}
            onLiveSyncClick={handleLiveSyncClick}
            onChangeTab={handleChangeTab}
            onChangeGraphLayout={(layout) =>
              void handleChangeGraphLayout(layout)
            }
            onOpenFileDiff={handleOpenFileDiff}
            onRefreshEvents={handleRefresh}
            onClearSession={() => handleSelectSession(null)}
            onProjectUpdated={handleProjectUpdated}
            onInspectSessionInGraph={handleInspectSessionInGraph}
            onOpenConversation={handleOpenConversation}
            onSessionDeleted={handleSessionDeleted}
            onOpenCaptureOptions={() => openOptions('capture')}
            onOpenUsageOptions={() => openOptions('usage')}
            onAddFirstProject={
              projectsState === 'ready' && projects.length === 0
                ? () => {
                    // O projeto novo e os erros de cadastro aparecem na barra lateral.
                    setRailOpen(true);
                    void handlePickProject();
                  }
                : undefined
            }
          />
        </div>

        <footer
          className="status-bar app-bottom-bar"
          aria-hidden={optionsOpen}
          inert={optionsOpen}
        >
          <button
            ref={optionsToggleRef}
            type="button"
            className={
              optionsOpen
                ? 'options-corner-btn options-corner-btn--active'
                : 'options-corner-btn'
            }
            title={translate(locale, 'shell.optionsTitle')}
            aria-expanded={optionsOpen}
            aria-controls="workspace-options-view"
            onClick={toggleOptions}
          >
            <SettingsIcon size={14} />
            <span>{translate(locale, 'shell.options')}</span>
          </button>

          <span className="status-bar-divider" aria-hidden="true" />

          {statusState.kind === 'loading' && (
            <span className="status-bar-item" role="status">
              <span
                className="status-dot status-dot--muted"
                aria-hidden="true"
              />
              {translate(locale, 'shell.statusChecking')}
            </span>
          )}
          {statusState.kind === 'error' && (
            <span
              className="status-bar-item status-bar-item--error"
              role="alert"
            >
              <span
                className="status-dot status-dot--error"
                aria-hidden="true"
              />
              {statusState.message}
            </span>
          )}
          {statusState.kind === 'ready' && (
            <span
              className={
                statusState.status.persistence.healthy &&
                statusState.status.ipc.contextIsolated &&
                statusState.status.ipc.sandboxed
                  ? 'status-bar-item status-bar-item--ok'
                  : 'status-bar-item status-bar-item--warning'
              }
            >
              <span
                className={
                  statusState.status.persistence.healthy &&
                  statusState.status.ipc.contextIsolated &&
                  statusState.status.ipc.sandboxed
                    ? 'status-dot status-dot--ok'
                    : 'status-dot status-dot--warning'
                }
                aria-hidden="true"
              />
              {statusState.status.persistence.healthy &&
              statusState.status.ipc.contextIsolated &&
              statusState.status.ipc.sandboxed
                ? translate(locale, 'shell.statusConnected')
                : translate(locale, 'shell.statusAttention')}
            </span>
          )}

          <span className="status-bar-spacer" />

          <button
            type="button"
            className="status-bar-action"
            onClick={() => openOptions('diagnostics')}
          >
            {translate(locale, 'shell.diagnostics')}
          </button>
        </footer>

        <OptionsView
          open={optionsOpen}
          initialCategory={optionsCategory}
          openSignal={optionsOpenSignal}
          selectedProject={selectedProject}
          graphLayout={graphLayout}
          theme={theme}
          locale={locale}
          localeVersion={localeVersion}
          statusState={statusState}
          integrationVersion={integrationVersion}
          captureHarness={captureHarness}
          onCaptureHarnessChange={handleCaptureHarnessChange}
          onProjectRelocated={handleProjectRelocated}
          onClose={closeOptions}
          onChangeGraphLayout={(layout) => void handleChangeGraphLayout(layout)}
          onChangeTheme={(nextTheme) => void handleChangeTheme(nextTheme)}
          onChangeLocale={(nextLocale) => void handleChangeLocale(nextLocale)}
          onProjectUpdated={handleProjectUpdated}
          onIntegrationChanged={handleIntegrationChanged}
          onRefreshEvents={handleRefresh}
          onOpenModule={handleOpenDrawerModule}
        />
      </div>
    </LocaleProvider>
  );
}

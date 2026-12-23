import { app, BrowserWindow, nativeTheme } from 'electron';
import {
  APP_THEME_PREF_KEY,
  APP_THEME_WINDOW_BACKGROUNDS,
  type AppThemeId,
  DEFAULT_APP_THEME,
  parseAppTheme,
} from '../core/domain/theme';
import {
  exportMarkdownReportToPath,
  exportProjectHistoryJsonToPath,
  inspectProjectFileDiff,
  inspectProjectFileTree,
} from '../infrastructure/filesystem';
import { IPC_CHANNELS } from '../shared/ipc/channels';
import { bootstrapMainRuntime, type MainRuntimeContext } from './bootstrap';
import { registerIpcHandlers } from './ipc-handlers';
import {
  createMainWindow,
  resolveDevRendererUrl,
  resolveRendererFileUrl,
} from './window';

const SMOKE_TIMEOUT_MS = 15_000;
const APP_USER_MODEL_ID = 'com.agentcontrol.desktop';

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
}

const isSmokeTest =
  !app.isPackaged &&
  (process.env.AGENT_CONTROL_SMOKE_TEST === '1' ||
    process.argv.includes('--smoke-test'));

let runtime: MainRuntimeContext | null = null;
let smokeTimer: ReturnType<typeof setTimeout> | null = null;
let mainWindow: BrowserWindow | null = null;
let currentTheme: AppThemeId = DEFAULT_APP_THEME;

function clearSmokeTimer(): void {
  if (smokeTimer) {
    clearTimeout(smokeTimer);
    smokeTimer = null;
  }
}

function exitWithCleanup(code: number): void {
  clearSmokeTimer();
  runtime?.shutdown();
  app.exit(code);
}

function openWindow(): BrowserWindow {
  const created = createMainWindow({
    show: !isSmokeTest,
    isPackaged: app.isPackaged,
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
    backgroundColor: APP_THEME_WINDOW_BACKGROUNDS[currentTheme],
    onLoadError: (error) => {
      const detail = error instanceof Error ? error.message : String(error);
      process.stderr.write(`AGENT_CONTROL_WINDOW_LOAD_ERROR: ${detail}\n`);
      if (isSmokeTest) {
        exitWithCleanup(1);
      }
    },
  });

  created.on('closed', () => {
    if (mainWindow === created) {
      mainWindow = null;
    }
  });

  mainWindow = created;
  return created;
}

function startApplication(): void {
  const allowedFileUrl = resolveRendererFileUrl();
  const { allowedDevOrigin } = resolveDevRendererUrl(
    process.env.ELECTRON_RENDERER_URL,
    app.isPackaged,
  );

  const activeRuntime = bootstrapMainRuntime({
    enableWatchers: !isSmokeTest,
    onSkillsTerminalEvent: (event) => {
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        !mainWindow.webContents.isDestroyed()
      ) {
        mainWindow.webContents.send(IPC_CHANNELS.SKILLS_TERMINAL_EVENT, event);
      }
    },
  });
  runtime = activeRuntime;
  currentTheme = parseAppTheme(
    activeRuntime.persistence.preferences.get(APP_THEME_PREF_KEY),
  );
  nativeTheme.themeSource = currentTheme;

  registerIpcHandlers(
    {
      getSystemHealth: activeRuntime.getSystemHealth,
      listProjects: activeRuntime.listProjects,
      registerProject: activeRuntime.registerProject,
      relocateProject: activeRuntime.relocateProject,
      updateProjectMemoryLocation: activeRuntime.updateProjectMemoryLocation,
      memoryStore: activeRuntime.memoryStore,
      skillsStore: activeRuntime.skillsStore,
      skillsTerminal: activeRuntime.skillsTerminal,
      credentialStore: activeRuntime.credentialStore,
      aiGateway: activeRuntime.aiGateway,
      listSessions: activeRuntime.listSessions,
      queryEvents: activeRuntime.queryEvents,
      getSessionGraph: activeRuntime.getSessionGraph,
      getUsageOverview: activeRuntime.getUsageOverview,
      history: {
        getOverview: activeRuntime.getHistoryOverview,
        compareSessions: activeRuntime.compareSessions,
        searchEvents: activeRuntime.searchHistoryEvents,
        deleteSession: activeRuntime.deleteHistorySession,
        getStorageInfo: activeRuntime.getHistoryStorageInfo,
        exportReportToPath: exportMarkdownReportToPath,
        exportProjectJsonToPath: (project, destAbsPath) =>
          exportProjectHistoryJsonToPath({
            destAbsPath,
            project,
            sessions: activeRuntime.persistence.sessions.listByProject(
              project.id,
            ),
            eventBatches:
              activeRuntime.persistence.history.iterateProjectEvents(
                project.id,
              ),
          }),
      },
      preferences: activeRuntime.persistence.preferences,
      listUsageModels: () => activeRuntime.persistence.usage.listModels(),
      onThemeChanged: (theme) => {
        currentTheme = theme;
        nativeTheme.themeSource = theme;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setBackgroundColor(APP_THEME_WINDOW_BACKGROUNDS[theme]);
        }
      },
      listProjectFiles: (project) => inspectProjectFileTree(project),
      getProjectFileDiff: (project, relativePath) =>
        inspectProjectFileDiff(project, relativePath),
      watchers: activeRuntime.watchers,
      captureLog: activeRuntime.captureLog,
      harnessAdapters: activeRuntime.harnessAdapters,
      findProjectById: (projectId) =>
        activeRuntime.persistence.projects.findById(projectId),
      findIntegration: (projectId, harness) =>
        activeRuntime.persistence.integrations.findByProjectAndHarness(
          projectId,
          harness,
        ),
      getWindow: () => mainWindow,
    },
    {
      allowedFileUrl,
      allowedDevOrigin,
      onFirstStatusServed: isSmokeTest
        ? (status) => {
            process.stdout.write(
              `AGENT_CONTROL_SMOKE_OK schemaVersion=${status.persistence.schemaVersion}\n`,
            );
            // Aguarda o envio da resposta IPC antes de encerrar o processo.
            setImmediate(() => {
              exitWithCleanup(status.persistence.healthy ? 0 : 1);
            });
          }
        : undefined,
    },
  );

  if (isSmokeTest) {
    smokeTimer = setTimeout(() => {
      process.stderr.write('AGENT_CONTROL_SMOKE_TIMEOUT\n');
      exitWithCleanup(1);
    }, SMOKE_TIMEOUT_MS);
  }

  openWindow();
  if (!isSmokeTest) {
    setImmediate(() => {
      activeRuntime.startWatchers();
    });
  }
}

const hasInstanceLock = isSmokeTest ? true : app.requestSingleInstanceLock();

if (!hasInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      return;
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(() => {
      startApplication();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          openWindow();
        }
      });
    })
    .catch((error: unknown) => {
      const message =
        error instanceof Error
          ? error.message
          : 'Erro desconhecido na inicializacao.';
      process.stderr.write(`AGENT_CONTROL_STARTUP_ERROR: ${message}\n`);
      exitWithCleanup(1);
    });
}

app.on('before-quit', () => {
  clearSmokeTimer();
  runtime?.shutdown();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

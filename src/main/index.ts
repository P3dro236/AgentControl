import { app, BrowserWindow } from 'electron';
import { bootstrapMainRuntime, type MainRuntimeContext } from './bootstrap';
import { parseAllowedDevOrigin, registerIpcHandlers } from './ipc-handlers';
import { createMainWindow } from './window';

const SMOKE_TIMEOUT_MS = 15_000;

const isSmokeTest =
  process.env.AGENT_CONTROL_SMOKE_TEST === '1' ||
  process.argv.includes('--smoke-test');

let runtime: MainRuntimeContext | null = null;
let smokeTimer: ReturnType<typeof setTimeout> | null = null;

function clearSmokeTimer(): void {
  if (smokeTimer) {
    clearTimeout(smokeTimer);
    smokeTimer = null;
  }
}

function startApplication(): void {
  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  const allowedDevOrigin = parseAllowedDevOrigin(rendererUrl);

  runtime = bootstrapMainRuntime();

  registerIpcHandlers(runtime.getSystemHealth, {
    allowedDevOrigin,
    onFirstStatusServed: isSmokeTest
      ? (status) => {
          clearSmokeTimer();
          process.stdout.write(
            `AGENT_CONTROL_SMOKE_OK schemaVersion=${status.persistence.schemaVersion}\n`,
          );
          runtime?.shutdown();
          app.exit(status.persistence.healthy ? 0 : 1);
        }
      : undefined,
  });

  if (isSmokeTest) {
    smokeTimer = setTimeout(() => {
      process.stderr.write('AGENT_CONTROL_SMOKE_TIMEOUT\n');
      runtime?.shutdown();
      app.exit(1);
    }, SMOKE_TIMEOUT_MS);
  }

  createMainWindow({
    show: !isSmokeTest,
    rendererUrl,
  });
}

app
  .whenReady()
  .then(() => {
    startApplication();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow({
          show: !isSmokeTest,
          rendererUrl: process.env.ELECTRON_RENDERER_URL,
        });
      }
    });
  })
  .catch((error: unknown) => {
    clearSmokeTimer();
    const message =
      error instanceof Error
        ? error.message
        : 'Erro desconhecido na inicializacao.';
    process.stderr.write(`AGENT_CONTROL_STARTUP_ERROR: ${message}\n`);
    runtime?.shutdown();
    app.exit(1);
  });

app.on('before-quit', () => {
  clearSmokeTimer();
  runtime?.shutdown();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

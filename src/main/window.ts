import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow } from 'electron';
import { isTrustedSenderUrl, parseAllowedDevOrigin } from './ipc-handlers';

export interface MainWindowOptions {
  readonly show: boolean;
  readonly rendererUrl?: string;
}

function resolvePreloadPath(): string {
  const cjsPath = join(__dirname, '../preload/index.cjs');
  if (existsSync(cjsPath)) {
    return cjsPath;
  }
  return join(__dirname, '../preload/index.js');
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const allowedDevOrigin = parseAllowedDevOrigin(options.rendererUrl);

  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    show: options.show,
    backgroundColor: '#0E0F0E',
    title: 'Agent Control',
    autoHideMenuBar: true,
    webPreferences: {
      preload: resolvePreloadPath(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedSenderUrl(targetUrl, allowedDevOrigin)) {
      event.preventDefault();
    }
  });

  if (options.rendererUrl) {
    void window.loadURL(options.rendererUrl);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return window;
}

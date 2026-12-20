import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow } from 'electron';
import {
  APP_THEME_WINDOW_BACKGROUNDS,
  DEFAULT_APP_THEME,
} from '../core/domain/theme';
import { isTrustedSenderUrl, parseAllowedDevOrigin } from './ipc-handlers';

export const MAIN_WINDOW_SECURITY_PREFERENCES = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
} as const;

export interface ResolvedDevRenderer {
  readonly rendererUrl?: string;
  readonly allowedDevOrigin?: string;
}

export function resolveDevRendererUrl(
  rawUrl: string | undefined,
  isPackaged: boolean,
): ResolvedDevRenderer {
  if (isPackaged) {
    return {};
  }

  const allowedDevOrigin = parseAllowedDevOrigin(rawUrl);
  if (!allowedDevOrigin || !rawUrl) {
    return {};
  }

  return { rendererUrl: rawUrl, allowedDevOrigin };
}

export function resolveRendererHtmlPath(baseDir: string = __dirname): string {
  return resolve(baseDir, '../renderer/index.html');
}

export function resolveRendererFileUrl(baseDir: string = __dirname): string {
  return pathToFileURL(resolveRendererHtmlPath(baseDir)).href;
}

export function buildContentSecurityPolicy(allowedDevOrigin?: string): string {
  if (allowedDevOrigin) {
    return [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline' ${allowedDevOrigin}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      `connect-src 'self' ${allowedDevOrigin} ws://localhost:* ws://127.0.0.1:*`,
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; ');
  }

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function resolveWindowIconPath(
  baseDir: string = __dirname,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const candidates =
    platform === 'win32'
      ? ['../../build/icon.ico', '../../build/icon.png']
      : ['../../build/icon.png', '../../build/icon.ico'];
  for (const relative of candidates) {
    const candidate = resolve(baseDir, relative);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function resolvePreloadPath(baseDir: string = __dirname): string {
  const cjsPath = join(baseDir, '../preload/index.cjs');
  if (existsSync(cjsPath)) {
    return cjsPath;
  }
  return join(baseDir, '../preload/index.js');
}

export interface MainWindowOptions {
  readonly show: boolean;
  readonly isPackaged: boolean;
  readonly rendererUrl?: string;
  readonly baseDir?: string;
  readonly backgroundColor?: string;
  readonly onLoadError?: (error: unknown) => void;
}

const registeredCspSessions = new WeakSet<object>();

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const baseDir = options.baseDir ?? __dirname;
  const rendererHtmlPath = resolveRendererHtmlPath(baseDir);
  const allowedFileUrl = resolveRendererFileUrl(baseDir);
  const { rendererUrl, allowedDevOrigin } = resolveDevRendererUrl(
    options.rendererUrl,
    options.isPackaged,
  );
  const cspHeader = buildContentSecurityPolicy(allowedDevOrigin);
  const icon = resolveWindowIconPath(baseDir);

  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    show: options.show,
    backgroundColor:
      options.backgroundColor ??
      APP_THEME_WINDOW_BACKGROUNDS[DEFAULT_APP_THEME],
    title: 'Agent Control',
    ...(icon ? { icon } : {}),
    autoHideMenuBar: true,
    webPreferences: {
      preload: resolvePreloadPath(baseDir),
      ...MAIN_WINDOW_SECURITY_PREFERENCES,
      spellcheck: false,
    },
  });

  const windowSession = window.webContents.session;
  if (!registeredCspSessions.has(windowSession)) {
    registeredCspSessions.add(windowSession);
    windowSession.webRequest.onHeadersReceived(
      { urls: ['http://*/*', 'https://*/*'] },
      (details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [cspHeader],
          },
        });
      },
    );
    windowSession.setPermissionRequestHandler?.(
      (_wc, _permission, callback) => {
        callback(false);
      },
    );
    windowSession.setPermissionCheckHandler?.(() => false);
  }

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const blockUntrustedNavigation = (
    event: { preventDefault: () => void },
    targetUrl: string,
  ): void => {
    if (
      !isTrustedSenderUrl(targetUrl, {
        allowedFileUrl,
        allowedDevOrigin,
      })
    ) {
      event.preventDefault();
    }
  };
  window.webContents.on('will-navigate', blockUntrustedNavigation);
  window.webContents.on('will-redirect', blockUntrustedNavigation);

  const handleLoadError =
    options.onLoadError ??
    ((error: unknown) => {
      const detail = error instanceof Error ? error.message : String(error);
      process.stderr.write(`AGENT_CONTROL_WINDOW_LOAD_ERROR: ${detail}\n`);
    });

  const loadPromise = rendererUrl
    ? window.loadURL(rendererUrl)
    : window.loadFile(rendererHtmlPath);

  loadPromise.catch(handleLoadError);

  return window;
}

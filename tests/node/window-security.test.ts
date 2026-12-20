import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  listeners: new Map<string, (...args: unknown[]) => void>(),
  windowOpenHandler: undefined as (() => { action: string }) | undefined,
  permissionRequestHandler: undefined as
    | ((
        wc: unknown,
        perm: string,
        callback: (granted: boolean) => void,
      ) => void)
    | undefined,
  permissionCheckHandler: undefined as (() => boolean) | undefined,
  headersHandler: undefined as
    | ((
        details: { responseHeaders?: Record<string, string[]> },
        callback: (res: { responseHeaders: Record<string, string[]> }) => void,
      ) => void)
    | undefined,
  capturedOptions: undefined as Record<string, unknown> | undefined,
  loadFileMock: vi.fn(),
  loadURLMock: vi.fn(),
}));

vi.mock('electron', () => {
  class MockBrowserWindow {
    readonly webContents = {
      session: {
        webRequest: {
          onHeadersReceived: (
            _filter: { urls: string[] },
            handler: typeof mockState.headersHandler,
          ) => {
            mockState.headersHandler = handler;
          },
        },
        setPermissionRequestHandler: (
          handler: typeof mockState.permissionRequestHandler,
        ) => {
          mockState.permissionRequestHandler = handler;
        },
        setPermissionCheckHandler: (
          handler: typeof mockState.permissionCheckHandler,
        ) => {
          mockState.permissionCheckHandler = handler;
        },
      },
      setWindowOpenHandler: (handler: typeof mockState.windowOpenHandler) => {
        mockState.windowOpenHandler = handler;
      },
      on: (event: string, listener: (...args: unknown[]) => void) => {
        mockState.listeners.set(event, listener);
      },
    };

    constructor(options: Record<string, unknown>) {
      mockState.capturedOptions = options;
    }

    loadFile = mockState.loadFileMock;
    loadURL = mockState.loadURLMock;
  }

  return { BrowserWindow: MockBrowserWindow };
});

import {
  buildContentSecurityPolicy,
  createMainWindow,
  resolveDevRendererUrl,
  resolveRendererFileUrl,
  resolveWindowIconPath,
} from '../../src/main/window';

beforeEach(() => {
  mockState.listeners.clear();
  mockState.windowOpenHandler = undefined;
  mockState.headersHandler = undefined;
  mockState.capturedOptions = undefined;
  mockState.loadFileMock.mockReset().mockResolvedValue(undefined);
  mockState.loadURLMock.mockReset().mockResolvedValue(undefined);
});

describe('createMainWindow e politicas de seguranca Electron', () => {
  it('rejeita ELECTRON_RENDERER_URL quando empacotado ou com origem invalida', () => {
    expect(resolveDevRendererUrl('http://localhost:5173', true)).toEqual({});
    expect(resolveDevRendererUrl('https://evil.example', false)).toEqual({});
    expect(resolveDevRendererUrl('file:///C:/evil.html', false)).toEqual({});
    expect(
      resolveDevRendererUrl('http://localhost:5173/index.html', false),
    ).toEqual({
      rendererUrl: 'http://localhost:5173/index.html',
      allowedDevOrigin: 'http://localhost:5173',
    });
  });

  it('aplica webPreferences seguros, CSP restritiva, bloqueio de popup e will-navigate', () => {
    const baseDir = 'C:\\app\\out\\main';
    createMainWindow({
      show: false,
      isPackaged: true,
      rendererUrl: 'https://evil.example',
      baseDir,
    });

    const prefs = mockState.capturedOptions?.webPreferences as Record<
      string,
      unknown
    >;
    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.sandbox).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.webSecurity).toBe(true);

    // Mesmo com rendererUrl maliciosa, deve carregar o arquivo local.
    expect(mockState.loadURLMock).not.toHaveBeenCalled();
    expect(mockState.loadFileMock).toHaveBeenCalledTimes(1);

    expect(mockState.windowOpenHandler?.()).toEqual({ action: 'deny' });

    const willNavigate = mockState.listeners.get('will-navigate');
    expect(willNavigate).toBeDefined();

    const preventExternal = vi.fn();
    willNavigate?.({ preventDefault: preventExternal }, 'https://evil.example');
    expect(preventExternal).toHaveBeenCalledTimes(1);

    const preventArbitraryFile = vi.fn();
    willNavigate?.(
      { preventDefault: preventArbitraryFile },
      'file:///C:/Users/victim/dropped.html',
    );
    expect(preventArbitraryFile).toHaveBeenCalledTimes(1);

    const preventOwnFile = vi.fn();
    willNavigate?.(
      { preventDefault: preventOwnFile },
      resolveRendererFileUrl(baseDir),
    );
    expect(preventOwnFile).not.toHaveBeenCalled();

    const cspCallback = vi.fn();
    mockState.headersHandler?.({ responseHeaders: {} }, cspCallback);
    const headers = cspCallback.mock.calls[0]?.[0]?.responseHeaders as Record<
      string,
      string[]
    >;
    expect(headers['Content-Security-Policy']?.[0]).toBe(
      buildContentSecurityPolicy(undefined),
    );

    const permCallback = vi.fn();
    mockState.permissionRequestHandler?.({}, 'media', permCallback);
    expect(permCallback).toHaveBeenCalledWith(false);
    expect(mockState.permissionCheckHandler?.()).toBe(false);

    const willRedirect = mockState.listeners.get('will-redirect');
    expect(willRedirect).toBeDefined();
    const preventRedirect = vi.fn();
    willRedirect?.({ preventDefault: preventRedirect }, 'https://evil.example');
    expect(preventRedirect).toHaveBeenCalledTimes(1);
  });

  it('encaminha falha de loadFile para onLoadError sem deixar promise sem tratamento', async () => {
    const onLoadError = vi.fn();
    mockState.loadFileMock.mockRejectedValueOnce(
      new Error('ENOENT index.html'),
    );

    createMainWindow({
      show: false,
      isPackaged: true,
      onLoadError,
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(onLoadError).toHaveBeenCalledTimes(1);
  });

  it('resolve e aplica icone da janela em modo dev sem exigir arquivo inexistente', () => {
    const devOutMainDir = resolve(process.cwd(), 'out', 'main');
    const winIcon = resolveWindowIconPath(devOutMainDir, 'win32');
    const linuxIcon = resolveWindowIconPath(devOutMainDir, 'linux');

    expect(winIcon).toBe(resolve(process.cwd(), 'build', 'icon.ico'));
    expect(linuxIcon).toBe(resolve(process.cwd(), 'build', 'icon.png'));
    const missingBaseDir = resolve(
      process.cwd(),
      'nonexistent',
      'nested',
      'main',
    );
    expect(resolveWindowIconPath(missingBaseDir)).toBeUndefined();

    createMainWindow({
      show: false,
      isPackaged: false,
      baseDir: devOutMainDir,
    });
    expect(mockState.capturedOptions?.icon).toBe(
      resolveWindowIconPath(devOutMainDir),
    );

    createMainWindow({
      show: false,
      isPackaged: true,
      baseDir: missingBaseDir,
    });
    expect(mockState.capturedOptions?.icon).toBeUndefined();
  });
});

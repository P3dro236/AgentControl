import { tmpdir } from 'node:os';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_USAGE_SETTINGS } from '../../src/core/domain/usage-settings';
import type { HealthReadablePort } from '../../src/core/ports/persistence-port';
import { GetSystemHealthUseCase } from '../../src/core/use-cases/get-system-health';
import { IPC_CHANNELS } from '../../src/shared/ipc/channels';

const { handleMock, showOpenDialogMock } = vi.hoisted(() => ({
  handleMock: vi.fn(),
  showOpenDialogMock: vi.fn(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: handleMock,
  },
  dialog: {
    showOpenDialog: showOpenDialogMock,
  },
}));

import {
  createSystemStatusHandler,
  isTrustedSenderUrl,
  parseAllowedDevOrigin,
  registerIpcHandlers,
} from '../../src/main/ipc-handlers';

const ALLOWED_FILE_URL = 'file:///C:/app/out/renderer/index.html';

function createUseCase(shouldThrow = false): GetSystemHealthUseCase {
  const persistence: HealthReadablePort = {
    getHealth: () => {
      if (shouldThrow) {
        throw new Error('SECRET_INTERNAL_STACK_DETAIL_12345');
      }
      return {
        engine: 'node:sqlite',
        journalMode: 'WAL',
        schemaVersion: 3,
        appliedMigrations: 3,
        healthy: true,
      };
    },
  };

  return new GetSystemHealthUseCase(persistence, {
    appVersion: '0.1.0',
    platform: 'win32',
    electronVersion: '45.8.2',
    nodeVersion: '24.22.3',
    ipc: { contextIsolated: true, sandboxed: true },
  });
}

beforeEach(() => {
  handleMock.mockReset();
});

describe('IPC handlers (seguranca e validacao)', () => {
  it('aceita apenas o file:// exato do renderer ou dev origin localhost/127.0.0.1 autorizado', () => {
    const devOrigin = parseAllowedDevOrigin('http://localhost:5173/index.html');
    expect(devOrigin).toBe('http://localhost:5173');
    expect(parseAllowedDevOrigin('http://127.0.0.1:4173/')).toBe(
      'http://127.0.0.1:4173',
    );
    expect(parseAllowedDevOrigin('https://evil.example')).toBeUndefined();
    expect(parseAllowedDevOrigin('file:///C:/evil.html')).toBeUndefined();

    const policy = {
      allowedFileUrl: ALLOWED_FILE_URL,
      allowedDevOrigin: devOrigin,
      platform: 'win32',
    };

    expect(
      isTrustedSenderUrl(
        'file:///c:/app/out/renderer/index.html?x=1#top',
        policy,
      ),
    ).toBe(true);
    expect(
      isTrustedSenderUrl('file:///C:/Users/victim/evil.html', policy),
    ).toBe(false);
    expect(
      isTrustedSenderUrl(
        'file://evil.example/C:/app/out/renderer/index.html',
        policy,
      ),
    ).toBe(false);
    expect(isTrustedSenderUrl('http://localhost:5173/', policy)).toBe(true);
    expect(isTrustedSenderUrl('http://localhost:9999/', policy)).toBe(false);
    expect(
      isTrustedSenderUrl('http://localhost:5173/', {
        allowedFileUrl: ALLOWED_FILE_URL,
      }),
    ).toBe(false);
    expect(isTrustedSenderUrl('https://evil.example', policy)).toBe(false);
    expect(isTrustedSenderUrl('javascript:alert(1)', policy)).toBe(false);
    expect(isTrustedSenderUrl(undefined, policy)).toBe(false);
  });

  it('rejeita frame nulo, iframe, origem nao autorizada e argumentos inesperados', () => {
    const handler = createSystemStatusHandler(createUseCase(), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
    });

    expect(handler(null, [])).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED_SENDER' },
    });
    expect(
      handler({ url: ALLOWED_FILE_URL, parent: { id: 1 } }, []),
    ).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED_SENDER' },
    });
    expect(
      handler({ url: 'file:///C:/other.html', parent: null }, []),
    ).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED_SENDER' },
    });

    const invalidArgs = handler({ url: ALLOWED_FILE_URL, parent: null }, [
      { extra: true },
    ]);
    expect(invalidArgs.ok).toBe(false);
    if (!invalidArgs.ok) {
      expect(invalidArgs.error.code).toBe('INVALID_ARGUMENTS');
      expect(invalidArgs.error.message).toContain('não');
    }
  });

  it('retorna SystemStatus valido e aciona callback de primeira resposta uma unica vez', () => {
    const onFirst = vi.fn();
    const handler = createSystemStatusHandler(createUseCase(), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
      onFirstStatusServed: onFirst,
    });

    const frame = { url: ALLOWED_FILE_URL, parent: null };
    expect(handler(frame, []).ok).toBe(true);
    expect(handler(frame, []).ok).toBe(true);
    expect(onFirst).toHaveBeenCalledTimes(1);
  });

  it('sanitiza erros internos na resposta e registra no onError local', () => {
    const onError = vi.fn();
    const handler = createSystemStatusHandler(createUseCase(true), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
      onError,
    });

    const response = handler({ url: ALLOWED_FILE_URL, parent: null }, []);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe('INTERNAL_STATUS_ERROR');
      expect(response.error.message).not.toContain(
        'SECRET_INTERNAL_STACK_DETAIL',
      );
    }
  });

  it('registra o handler no ipcMain repassando event.senderFrame', () => {
    registerIpcHandlers(createUseCase(), {
      allowedFileUrl: ALLOWED_FILE_URL,
      platform: 'win32',
    });

    expect(handleMock).toHaveBeenCalledTimes(1);
    expect(handleMock.mock.calls[0]?.[0]).toBe(IPC_CHANNELS.SYSTEM_GET_STATUS);

    const registered = handleMock.mock.calls[0]?.[1] as (
      event: { senderFrame: { url: string; parent: unknown } | null },
      ...args: unknown[]
    ) => unknown;

    expect(registered({ senderFrame: null })).toMatchObject({ ok: false });
    expect(
      registered({ senderFrame: { url: ALLOWED_FILE_URL, parent: null } }),
    ).toMatchObject({ ok: true });
  });

  it('valida canais da Fase 1 (projects:register, sessions:list, events:query)', () => {
    const registerExecute = vi.fn().mockReturnValue({
      project: {
        id: 'p1',
        name: 'tmp',
        rootPath: tmpdir(),
        memoryLocation: 'project',
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
      created: true,
    });
    const listSessionsExecute = vi.fn().mockReturnValue([]);
    const queryEventsExecute = vi.fn().mockReturnValue([]);

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        listProjects: { execute: vi.fn().mockReturnValue([]) } as never,
        registerProject: { execute: registerExecute } as never,
        listSessions: { execute: listSessionsExecute } as never,
        queryEvents: { execute: queryEventsExecute } as never,
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    const reg = byChannel.get(IPC_CHANNELS.PROJECTS_REGISTER);
    expect(
      reg?.(frame, { rootPath: '/caminho/que/nao/existe/xyz' }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(reg?.(frame, { rootPath: tmpdir() })).toMatchObject({ ok: true });
    expect(registerExecute).toHaveBeenCalledTimes(1);

    const query = byChannel.get(IPC_CHANNELS.EVENTS_QUERY);
    expect(
      query?.(frame, { projectId: 'p1', fidelity: 'bogus' }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      query?.(frame, { projectId: 'p1', fidelity: 'native', limit: 50 }),
    ).toMatchObject({ ok: true });
    for (const invalid of [{ harness: 'bogus' }, { order: 'random' }]) {
      expect(query?.(frame, { projectId: 'p1', ...invalid })).toMatchObject({
        ok: false,
        error: { code: 'INVALID_ARGUMENTS' },
      });
    }
    query?.(frame, { projectId: 'p1', harness: 'codex', order: 'desc' });
    expect(queryEventsExecute).toHaveBeenLastCalledWith({
      projectId: 'p1',
      harness: 'codex',
      order: 'desc',
    });
  });

  it('valida canais Antigravity da Fase 2 incluindo autorizacao explicita', () => {
    const project = {
      id: 'p1',
      name: 'demo',
      rootPath: tmpdir(),
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const antigravity = {
      id: 'antigravity' as const,
      displayName: 'Antigravity',
      detect: vi.fn().mockReturnValue({
        detected: true,
        detectedPaths: ['/fake/.gemini/antigravity'],
        capabilities: {
          sessions: 'available',
          agents: 'available',
          delegation: 'available',
          messages: 'available',
          tools: 'available',
          phases: 'available',
          commands: 'available',
          files: 'available',
          runningSessions: 'available',
          cursorResume: 'available',
        },
      }),
      inspectCapabilities: vi.fn(),
      previewConfiguration: vi.fn().mockReturnValue({
        harness: 'antigravity',
        projectId: 'p1',
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        mayIncreaseTokens: false,
        files: [],
        structuredPrompt: 'prompt',
      }),
      applyConfiguration: vi.fn().mockReturnValue({
        projectId: 'p1',
        harness: 'antigravity',
        enabled: true,
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        authorizedAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      }),
      syncProject: vi.fn().mockReturnValue({
        sessionsDiscovered: 1,
        eventsAccepted: 3,
        duplicatesSkipped: 0,
        diagnosticsEmitted: 0,
        sourcesRead: 1,
      }),
      uninstall: vi.fn(),
    };

    const codex = {
      ...antigravity,
      id: 'codex' as const,
      displayName: 'Codex',
      syncProject: vi.fn(() => {
        throw new Error('falha');
      }),
    };

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        harnessAdapters: [antigravity, codex],
        findProjectById: (id) => (id === 'p1' ? project : null),
        findIntegration: () => null,
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_STATUS)?.(
        { senderFrame: null },
        { projectId: 'p1' },
      ),
    ).toMatchObject({ ok: false, error: { code: 'UNAUTHORIZED_SENDER' } });

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_STATUS)?.(frame, {
        projectId: 'missing',
      }),
    ).toMatchObject({ ok: false, error: { code: 'PROJECT_NOT_FOUND' } });

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_STATUS)?.(frame, {
        projectId: 'p1',
      }),
    ).toMatchObject({ ok: true });

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_PREVIEW)?.(frame, {
        projectId: 'p1',
        detailProfile: 'invalid',
        enableDiagnosticRule: false,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_CONFIGURE)?.(frame, {
        projectId: 'p1',
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        authorized: false,
      }),
    ).toMatchObject({ ok: false, error: { code: 'AUTHORIZATION_REQUIRED' } });
    expect(antigravity.applyConfiguration).not.toHaveBeenCalled();

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_CONFIGURE)?.(frame, {
        projectId: 'p1',
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        authorized: true,
      }),
    ).toMatchObject({ ok: true });
    expect(antigravity.applyConfiguration).toHaveBeenCalledTimes(1);

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_SYNC)?.(frame, {
        projectId: 'p1',
      }),
    ).toMatchObject({ ok: true, data: { eventsAccepted: 3 } });

    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_ANTIGRAVITY_UNINSTALL)?.(frame, {
        projectId: 'p1',
      }),
    ).toMatchObject({ ok: true, data: { removed: true } });
    expect(antigravity.uninstall).toHaveBeenCalledWith(project);

    // Cada harness tem canais, perfis e mensagens próprios.
    const codexStatus = byChannel.get(IPC_CHANNELS.INTEGRATIONS_CODEX_STATUS)?.(
      frame,
      { projectId: 'p1' },
    ) as {
      data: {
        profiles: { mayIncreaseTokens: boolean }[];
        projectFolderExists: boolean;
      };
    };
    expect(codexStatus.data.projectFolderExists).toBe(true);
    expect(
      codexStatus.data.profiles.some((profile) => profile.mayIncreaseTokens),
    ).toBe(false);
    expect(
      byChannel.get(IPC_CHANNELS.INTEGRATIONS_CODEX_SYNC)?.(frame, {
        projectId: 'p1',
      }),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'CODEX_SYNC_ERROR',
        message: 'Falha ao sincronizar eventos do Codex.',
      },
    });
    expect(byChannel.has(IPC_CHANNELS.INTEGRATIONS_CLAUDE_CODE_SYNC)).toBe(
      false,
    );
  });

  it('valida canais da Fase 3 (grafo, preferencias de layout, arvore e diff)', async () => {
    const project = {
      id: 'p1',
      name: 'demo',
      rootPath: tmpdir(),
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const prefsStore = new Map<string, string>();
    const getSessionGraphExecute = vi
      .fn()
      .mockImplementation(({ sessionId }) =>
        sessionId === 's1'
          ? {
              projectId: 'p1',
              session: null,
              state: 'completed',
              incompleteDataReasons: [],
              isTruncated: false,
              actors: [],
              tools: [],
              edges: [],
              messages: [],
              fileChanges: [],
              timeline: [],
            }
          : null,
      );
    const listFilesMock = vi.fn().mockReturnValue({
      projectId: 'p1',
      rootPath: tmpdir(),
      entries: [],
      totalFiles: 0,
      totalDirectories: 0,
      truncated: false,
    });
    const getDiffMock = vi.fn().mockReturnValue({
      relativePath: 'README.md',
      status: 'unchanged',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    });

    const onThemeChanged = vi.fn();

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        getSessionGraph: { execute: getSessionGraphExecute } as never,
        preferences: {
          get: (key) => prefsStore.get(key) ?? null,
          set: (key, value) => {
            prefsStore.set(key, value);
          },
        },
        onThemeChanged,
        findProjectById: (id) => (id === 'p1' ? project : null),
        listProjectFiles: listFilesMock,
        getProjectFileDiff: getDiffMock,
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_GRAPH_LAYOUT)?.(frame),
    ).toMatchObject({ ok: true, data: { layout: 'hierarchy' } });

    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_SET_GRAPH_LAYOUT)?.(frame, {
        layout: 'invalid',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });

    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_SET_GRAPH_LAYOUT)?.(frame, {
        layout: 'radial',
      }),
    ).toMatchObject({ ok: true, data: { layout: 'radial' } });

    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_GRAPH_LAYOUT)?.(frame),
    ).toMatchObject({ ok: true, data: { layout: 'radial' } });

    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_THEME)?.({
        senderFrame: null,
      }),
    ).toMatchObject({ ok: false, error: { code: 'UNAUTHORIZED_SENDER' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_THEME)?.(frame),
    ).toMatchObject({ ok: true, data: { theme: 'dark' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_THEME)?.(frame, 'extra'),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_SET_THEME)?.(frame, {
        theme: 'solarized',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_SET_THEME)?.(frame, {
        theme: 'light',
      }),
    ).toMatchObject({ ok: true, data: { theme: 'light' } });
    expect(onThemeChanged).toHaveBeenCalledWith('light');
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_THEME)?.(frame),
    ).toMatchObject({ ok: true, data: { theme: 'light' } });

    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_LOCALE)?.({
        senderFrame: null,
      }),
    ).toMatchObject({ ok: false, error: { code: 'UNAUTHORIZED_SENDER' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_LOCALE)?.(frame),
    ).toMatchObject({ ok: true, data: { locale: 'pt-BR' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_LOCALE)?.(frame, 'extra'),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_SET_LOCALE)?.(frame, {
        locale: 'fr-FR',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_SET_LOCALE)?.(frame, {
        locale: 'en-US',
      }),
    ).toMatchObject({ ok: true, data: { locale: 'en-US' } });
    expect(
      byChannel.get(IPC_CHANNELS.PREFERENCES_GET_LOCALE)?.(frame),
    ).toMatchObject({ ok: true, data: { locale: 'en-US' } });

    expect(
      byChannel.get(IPC_CHANNELS.SESSIONS_GET_GRAPH)?.(frame, {
        projectId: 'p1',
        sessionId: 'missing',
      }),
    ).toMatchObject({ ok: false, error: { code: 'SESSION_NOT_FOUND' } });

    expect(
      byChannel.get(IPC_CHANNELS.SESSIONS_GET_GRAPH)?.(frame, {
        projectId: 'p1',
        sessionId: 's1',
      }),
    ).toMatchObject({ ok: true, data: { state: 'completed' } });

    expect(
      byChannel.get(IPC_CHANNELS.FILES_LIST_TREE)?.(frame, { projectId: 'p1' }),
    ).toMatchObject({ ok: true, data: { projectId: 'p1' } });

    expect(
      await byChannel.get(IPC_CHANNELS.FILES_GET_DIFF)?.(frame, {
        projectId: 'p1',
        relativePath: 'README.md',
      }),
    ).toMatchObject({ ok: true, data: { status: 'unchanged' } });
  });

  it('registra e valida os 6 canais IPC de memoria operacional da Fase 4', () => {
    const project = {
      id: 'p1',
      name: 'Demo',
      rootPath: '/repos/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const statusFixture = {
      scope: 'project' as const,
      projectId: 'p1',
      memoryLocation: 'project' as const,
      memoryRootPath: '/repos/demo/.agent-control',
      directoriesExist: true,
      onboardingCompleted: false,
      requiredTotal: 7,
      requiredPresent: 0,
      slots: [],
      files: [],
      onboardingPrompt: '# Prompt',
    };
    const docFixture = {
      scope: 'project' as const,
      projectId: 'p1',
      relativePath: 'README.md',
      absolutePath: '/repos/demo/.agent-control/README.md',
      content: '# Hi\n',
      sizeBytes: 5,
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const memoryStore = {
      getStatus: vi.fn().mockReturnValue(statusFixture),
      initializeStructure: vi.fn().mockReturnValue(statusFixture),
      readDocument: vi.fn().mockReturnValue(docFixture),
      writeDocument: vi
        .fn()
        .mockImplementation((_s, _p, _r, _c, createOnly?: boolean) => {
          if (createOnly) {
            const err = Object.assign(new Error('exists'), {
              code: 'FILE_ALREADY_EXISTS',
            });
            throw err;
          }
          return docFixture;
        }),
      validateProjectConsistency: vi.fn().mockReturnValue({
        projectId: 'p1',
        memoryRootPath: '/repos/demo/.agent-control',
        checkedAt: '2026-12-18T00:00:00.000Z',
        filesChecked: 1,
        findings: [],
        reconciliationPrompt: 'OK',
      }),
    };
    const updateLocationExecute = vi
      .fn()
      .mockReturnValue({ ...project, memoryLocation: 'central' });

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        findProjectById: (id) => (id === 'p1' ? project : null),
        memoryStore,
        updateProjectMemoryLocation: {
          execute: updateLocationExecute,
        } as never,
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    for (const ch of [
      IPC_CHANNELS.CONTEXT_GET_STATUS,
      IPC_CHANNELS.CONTEXT_SET_LOCATION,
      IPC_CHANNELS.CONTEXT_INIT_STRUCTURE,
      IPC_CHANNELS.CONTEXT_READ_FILE,
      IPC_CHANNELS.CONTEXT_WRITE_FILE,
      IPC_CHANNELS.CONTEXT_VALIDATE_CONSISTENCY,
    ]) {
      expect(byChannel.get(ch)?.({ senderFrame: null })).toMatchObject({
        ok: false,
        error: { code: 'UNAUTHORIZED_SENDER' },
      });
    }

    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_GET_STATUS)?.(frame, {
        scope: 'global',
      }),
    ).toMatchObject({ ok: true });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_GET_STATUS)?.(frame, {
        scope: 'global',
        projectId: 'p1',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_INIT_STRUCTURE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
      }),
    ).toMatchObject({ ok: true });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_READ_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'README.md',
      }),
    ).toMatchObject({ ok: true, data: { relativePath: 'README.md' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_WRITE_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'README.md',
        content: '# Dup',
        createOnly: true,
      }),
    ).toMatchObject({ ok: false, error: { code: 'FILE_ALREADY_EXISTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_WRITE_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'README.md',
        content: '# Updated',
      }),
    ).toMatchObject({ ok: true });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_SET_LOCATION)?.(frame, {
        projectId: 'p1',
        memoryLocation: 'central',
      }),
    ).toMatchObject({ ok: true, data: { memoryLocation: 'central' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_VALIDATE_CONSISTENCY)?.(frame, {
        projectId: 'p1',
      }),
    ).toMatchObject({ ok: true, data: { filesChecked: 1 } });

    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_GET_STATUS)?.(frame, {
        scope: 'invalid',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });

    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_GET_STATUS)?.(frame, {
        scope: 'project',
        projectId: 'missing',
      }),
    ).toMatchObject({ ok: false, error: { code: 'PROJECT_NOT_FOUND' } });

    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_WRITE_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'README.md',
        content: '# Hi',
        createOnly: 'yes',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });

    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_WRITE_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'README.md',
        content: 'x'.repeat(512 * 1024 + 1),
      }),
    ).toMatchObject({ ok: false, error: { code: 'FILE_TOO_LARGE' } });

    memoryStore.readDocument.mockImplementationOnce(() => {
      throw Object.assign(new Error('symlink'), { code: 'SYMLINK_BLOCKED' });
    });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_READ_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'link.md',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
  });

  it('registra e valida os canais IPC da Fase 5 (skills, terminal e credentials) sem vazar segredos', async () => {
    const project = {
      id: 'p1',
      name: 'Demo',
      rootPath: '/repos/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const loggedErrors: string[] = [];
    const skillsStore = {
      listSkills: vi.fn().mockReturnValue({
        scope: 'project',
        rootPath: '/repos/demo/.agents/skills',
        skills: [],
        conflicts: [],
      }),
      readSkill: vi.fn(),
      createSkill: vi.fn(),
      writeSkill: vi.fn(),
      duplicateSkill: vi.fn(),
      deleteSkill: vi.fn(),
      transferSkill: vi.fn(),
      importSkillFromPath: vi.fn(),
      exportSkillToPath: vi.fn(),
      resolveTerminalCwd: vi.fn().mockReturnValue('/repos/demo'),
    };
    const skillsTerminal = {
      getState: vi.fn().mockReturnValue({
        sessionId: null,
        status: 'idle',
        command: '',
        cwd: '',
        chunks: [],
        truncated: false,
      }),
      run: vi.fn().mockReturnValue({
        sessionId: 'term-1',
        status: 'running',
        command: 'npx skills add org/repo',
        cwd: '/repos/demo',
        chunks: [],
        truncated: false,
      }),
      writeStdin: vi.fn(),
      cancel: vi.fn().mockReturnValue({
        sessionId: 'term-1',
        status: 'canceled',
        command: '',
        cwd: '',
        chunks: [],
        truncated: false,
      }),
    };
    const secretVal = 'sk-never-log-this-secret';
    const credentialStore = {
      getStatus: vi
        .fn()
        .mockReturnValue({ available: true, backend: 'dpapi', keysCount: 0 }),
      listReferences: vi.fn().mockReturnValue([]),
      setSecret: vi.fn().mockImplementation(() => {
        throw new Error(`boom ${secretVal}`);
      }),
      deleteSecret: vi.fn().mockReturnValue(true),
      readSecretInternal: vi.fn().mockReturnValue(null),
    };

    const confirmTerminalCommand = vi.fn().mockResolvedValue(true);

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        findProjectById: (id) => (id === 'p1' ? project : null),
        skillsStore,
        skillsTerminal,
        credentialStore,
        confirmTerminalCommand,
      },
      {
        allowedFileUrl: ALLOWED_FILE_URL,
        platform: 'win32',
        onError: (_ch, err) => {
          loggedErrors.push(err instanceof Error ? err.message : String(err));
        },
      },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    for (const ch of [
      IPC_CHANNELS.SKILLS_LIST,
      IPC_CHANNELS.SKILLS_DELETE,
      IPC_CHANNELS.SKILLS_TERMINAL_RUN,
      IPC_CHANNELS.CREDENTIALS_SET,
      IPC_CHANNELS.CREDENTIALS_LIST,
    ]) {
      expect(byChannel.get(ch)?.({ senderFrame: null })).toMatchObject({
        ok: false,
        error: { code: 'UNAUTHORIZED_SENDER' },
      });
    }

    expect(
      byChannel.get(IPC_CHANNELS.SKILLS_DELETE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'frontend/a/SKILL.md',
        confirmed: false,
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED' } });

    expect(
      await byChannel.get(IPC_CHANNELS.SKILLS_TERMINAL_RUN)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        command: 'npx skills add org/repo',
        confirmed: false,
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED' } });

    expect(
      await byChannel.get(IPC_CHANNELS.SKILLS_TERMINAL_RUN)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        command: 'npm list\nwhoami',
        confirmed: true,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(skillsTerminal.run).not.toHaveBeenCalled();

    confirmTerminalCommand.mockResolvedValueOnce(false);
    expect(
      await byChannel.get(IPC_CHANNELS.SKILLS_TERMINAL_RUN)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        command: 'npx skills add org/repo',
        confirmed: true,
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED' } });
    expect(skillsTerminal.run).not.toHaveBeenCalled();

    expect(
      await byChannel.get(IPC_CHANNELS.SKILLS_TERMINAL_RUN)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        command: 'npx skills add org/repo',
        confirmed: true,
      }),
    ).toMatchObject({ ok: true, data: { sessionId: 'term-1' } });
    expect(confirmTerminalCommand).toHaveBeenCalledTimes(2);

    const credErr = byChannel.get(IPC_CHANNELS.CREDENTIALS_SET)?.(frame, {
      key: 'openai-key',
      label: 'OpenAI',
      secret: secretVal,
    });
    expect(credErr).toMatchObject({
      ok: false,
      error: { code: 'CREDENTIALS_SET_ERROR' },
    });
    expect(JSON.stringify(credErr)).not.toContain(secretVal);
    expect(loggedErrors.join('\n')).not.toContain(secretVal);

    expect(
      byChannel.get(IPC_CHANNELS.CREDENTIALS_DELETE)?.(frame, {
        key: 'openai-key',
      }),
    ).toMatchObject({ ok: true, data: { removed: true } });

    // Nenhum canal de leitura de segredo existe (IPC write-only).
    expect(byChannel.has('credentials:get')).toBe(false);

    // SKILLS_WRITE > 512 KB -> FILE_TOO_LARGE.
    expect(
      byChannel.get(IPC_CHANNELS.SKILLS_WRITE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'frontend/a/SKILL.md',
        content: 'x'.repeat(512 * 1024 + 1),
      }),
    ).toMatchObject({ ok: false, error: { code: 'FILE_TOO_LARGE' } });

    // SKILLS_EXPORT valida caminho/existência antes de abrir diálogo.
    skillsStore.readSkill.mockImplementationOnce(() => {
      throw Object.assign(new Error('invalid'), { code: 'INVALID_PATH' });
    });
    await expect(
      byChannel.get(IPC_CHANNELS.SKILLS_EXPORT)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: '../bad/SKILL.md',
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENTS' },
    });
  });

  it('valida origem e confirmed:true nos 7 canais IPC de IA', async () => {
    const aiGateway = {
      getConfigSnapshot: vi.fn().mockReturnValue({
        config: {
          providerId: 'google-gemini',
          model: 'gemini-4-hydrogen',
          credentialKey: 'gemini-key',
          updatedAt: null,
        },
        providers: [],
        discoveredModels: {},
      }),
      setConfig: vi.fn().mockReturnValue({
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
        credentialKey: 'gemini-key',
        updatedAt: '2026-12-18T00:00:00.000Z',
      }),
      listRemoteModels: vi.fn().mockResolvedValue({
        providerId: 'google-gemini',
        models: ['gemini-4-hydrogen'],
        fetchedAt: '2026-12-18T00:00:00.000Z',
      }),
      generateSkillQuestions: vi.fn().mockResolvedValue({
        requestId: 'r1',
        questions: [],
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
      }),
      generateSkillMarkdown: vi.fn().mockResolvedValue({
        requestId: 'r2',
        title: 'S',
        slug: 's',
        categoryLabel: 'Workflow',
        categoryFolder: 'workflow',
        isCustomCategory: false,
        summary: 'ok',
        markdown: '# S\n',
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
      }),
      editMarkdown: vi.fn().mockResolvedValue({
        requestId: 'r3',
        updatedMarkdown: '# S2\n',
        summary: 'ok',
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
      }),
      cancelRequest: vi.fn().mockReturnValue(true),
      cancelAll: vi.fn(),
    };

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        aiGateway,
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    for (const ch of [
      IPC_CHANNELS.AI_GET_CONFIG,
      IPC_CHANNELS.AI_SET_CONFIG,
      IPC_CHANNELS.AI_LIST_MODELS,
      IPC_CHANNELS.AI_GENERATE_SKILL_QUESTIONS,
      IPC_CHANNELS.AI_GENERATE_SKILL_MARKDOWN,
      IPC_CHANNELS.AI_EDIT_MARKDOWN,
      IPC_CHANNELS.AI_CANCEL,
    ]) {
      expect(byChannel.get(ch)?.({ senderFrame: null })).toMatchObject({
        ok: false,
        error: { code: 'UNAUTHORIZED_SENDER' },
      });
    }

    expect(byChannel.get(IPC_CHANNELS.AI_GET_CONFIG)?.(frame)).toMatchObject({
      ok: true,
    });
    expect(
      byChannel.get(IPC_CHANNELS.AI_SET_CONFIG)?.(frame, {
        providerId: 'google-gemini',
        model: 'gemini-2.5-flash',
        credentialKey: 'gemini-key',
      }),
    ).toMatchObject({ ok: false, error: { code: 'DEPRECATED_MODEL' } });

    await expect(
      byChannel.get(IPC_CHANNELS.AI_LIST_MODELS)?.(frame, {
        requestId: 'r-m',
        providerId: 'google-gemini',
        credentialKey: 'gemini-key',
        confirmed: false,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'CONFIRMATION_REQUIRED' },
    });

    await expect(
      byChannel.get(IPC_CHANNELS.AI_GENERATE_SKILL_QUESTIONS)?.(frame, {
        requestId: 'r-q',
        description: 'Teste',
        scope: 'global',
        confirmed: false,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'CONFIRMATION_REQUIRED' },
    });

    await expect(
      byChannel.get(IPC_CHANNELS.AI_GENERATE_SKILL_MARKDOWN)?.(frame, {
        requestId: 'r-g',
        description: 'Teste',
        scope: 'global',
        answers: [],
        confirmed: false,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'CONFIRMATION_REQUIRED' },
    });

    await expect(
      byChannel.get(IPC_CHANNELS.AI_EDIT_MARKDOWN)?.(frame, {
        requestId: 'r-e',
        targetKind: 'skill',
        documentPath: 'workflow/a/SKILL.md',
        currentMarkdown: '# A\n',
        instruction: 'Melhorar',
        confirmed: false,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'CONFIRMATION_REQUIRED' },
    });

    await expect(
      byChannel.get(IPC_CHANNELS.AI_EDIT_MARKDOWN)?.(frame, {
        requestId: 'r-e2',
        targetKind: 'skill',
        documentPath: 'workflow/a/SKILL.md',
        currentMarkdown: '# A\n',
        instruction: 'Melhorar',
        confirmed: true,
      }),
    ).resolves.toMatchObject({ ok: true, data: { updatedMarkdown: '# S2\n' } });

    expect(
      byChannel.get(IPC_CHANNELS.AI_CANCEL)?.(frame, { requestId: 'r-e2' }),
    ).toMatchObject({ ok: true, data: { canceled: true } });
  });

  it('valida origem, preços e limites nos canais de consumo', () => {
    const stored = new Map<string, unknown>();
    const getUsageOverview = {
      execute: vi.fn().mockReturnValue({ sessionCount: 0 }),
    };
    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        preferences: {
          get: (key: string) => stored.get(key) ?? null,
          set: (key: string, value: unknown) => stored.set(key, value),
        } as never,
        listUsageModels: () => ['modelo-a'],
        getUsageOverview: getUsageOverview as never,
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );
    const call = (channel: string, url: string, ...args: unknown[]) =>
      handleMock.mock.calls.find(([name]) => name === channel)?.[1](
        { senderFrame: { url, parent: null } },
        ...args,
      );
    const { USAGE_GET_OVERVIEW, USAGE_GET_SETTINGS, USAGE_SAVE_SETTINGS } =
      IPC_CHANNELS;
    const settings = {
      ...DEFAULT_USAGE_SETTINGS,
      prices: [{ model: 'modelo-a', inputPerMillion: 1, outputPerMillion: 2 }],
    };

    for (const channel of [
      USAGE_GET_OVERVIEW,
      USAGE_GET_SETTINGS,
      USAGE_SAVE_SETTINGS,
    ]) {
      expect(call(channel, 'https://evil.example', settings)).toMatchObject({
        ok: false,
        error: { code: 'UNAUTHORIZED_SENDER' },
      });
    }
    expect(call(USAGE_GET_SETTINGS, ALLOWED_FILE_URL)).toEqual({
      ok: true,
      data: { settings: DEFAULT_USAGE_SETTINGS, observedModels: ['modelo-a'] },
    });
    for (const invalid of [
      undefined,
      { ...settings, currency: 'X' },
      { ...settings, loops: { ...settings.loops, cycles: 0 } },
      {
        ...settings,
        prices: [{ model: 'a', inputPerMillion: -1, outputPerMillion: 2 }],
      },
    ]) {
      expect(
        call(USAGE_SAVE_SETTINGS, ALLOWED_FILE_URL, invalid),
      ).toMatchObject({ ok: false });
    }
    expect(stored.size).toBe(0);
    expect(call(USAGE_SAVE_SETTINGS, ALLOWED_FILE_URL, settings)).toMatchObject(
      { ok: true, data: { settings } },
    );
    expect(call(USAGE_GET_SETTINGS, ALLOWED_FILE_URL)).toMatchObject({
      data: { settings },
    });

    for (const invalid of [undefined, { fromDay: 'ontem' }]) {
      expect(call(USAGE_GET_OVERVIEW, ALLOWED_FILE_URL, invalid)).toMatchObject(
        { ok: false },
      );
    }
    expect(getUsageOverview.execute).not.toHaveBeenCalled();
    const filter = { fromDay: '2026-12-16', toDay: '2026-12-22' };
    expect(call(USAGE_GET_OVERVIEW, ALLOWED_FILE_URL, filter)).toEqual({
      ok: true,
      data: { sessionCount: 0 },
    });
    expect(getUsageOverview.execute).toHaveBeenCalledWith(filter);
  });

  it('valida origem e confirmed:true nos 7 canais IPC de histórico', async () => {
    const project = {
      id: 'p1',
      name: 'Demo',
      rootPath: '/repos/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const historyDeps = {
      getOverview: {
        execute: vi.fn().mockReturnValue({
          projectId: 'p1',
          projectName: 'Demo',
          markdownReport: '# Relatório\n',
        }),
      } as never,
      compareSessions: {
        execute: vi.fn().mockReturnValue({
          projectId: 'p1',
          markdownReport: '# Comparação\n',
        }),
      } as never,
      searchEvents: {
        execute: vi.fn().mockReturnValue({
          totalMatching: 0,
          limit: 100,
          offset: 0,
          hasMore: false,
          events: [],
        }),
      } as never,
      deleteSession: {
        execute: vi.fn().mockReturnValue({ removed: true, deletedEvents: 12 }),
      } as never,
      getStorageInfo: vi.fn().mockReturnValue({
        dbFileBytes: 4096,
        walFileBytes: 0,
        shmFileBytes: 0,
        totalSqliteBytes: 4096,
        retentionPolicy: 'indefinite',
        totalProjects: 1,
        totalSessions: 1,
        totalEvents: 12,
      }),
      exportReportToPath: vi.fn().mockReturnValue('/tmp/out.md'),
      exportProjectJsonToPath: vi.fn().mockReturnValue({
        exportedPath: '/tmp/out.json',
        sessionCount: 1,
        eventCount: 12,
      }),
    };

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        findProjectById: (id) => (id === 'p1' ? project : null),
        history: historyDeps,
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    for (const ch of [
      IPC_CHANNELS.HISTORY_GET_OVERVIEW,
      IPC_CHANNELS.HISTORY_COMPARE_SESSIONS,
      IPC_CHANNELS.HISTORY_SEARCH_EVENTS,
      IPC_CHANNELS.HISTORY_GET_STORAGE_INFO,
      IPC_CHANNELS.HISTORY_EXPORT_REPORT,
      IPC_CHANNELS.HISTORY_EXPORT_PROJECT_JSON,
      IPC_CHANNELS.HISTORY_DELETE_SESSION,
    ]) {
      expect(byChannel.get(ch)?.({ senderFrame: null })).toMatchObject({
        ok: false,
        error: { code: 'UNAUTHORIZED_SENDER' },
      });
    }

    expect(
      byChannel.get(IPC_CHANNELS.HISTORY_GET_OVERVIEW)?.(frame, {
        projectId: 'p1',
      }),
    ).toMatchObject({ ok: true });
    expect(
      byChannel.get(IPC_CHANNELS.HISTORY_GET_STORAGE_INFO)?.(frame),
    ).toMatchObject({ ok: true, data: { retentionPolicy: 'indefinite' } });
    expect(
      byChannel.get(IPC_CHANNELS.HISTORY_DELETE_SESSION)?.(frame, {
        projectId: 'p1',
        sessionId: 's1',
        confirmed: false,
      }),
    ).toMatchObject({ ok: false, error: { code: 'CONFIRMATION_REQUIRED' } });
    expect(
      byChannel.get(IPC_CHANNELS.HISTORY_DELETE_SESSION)?.(frame, {
        projectId: 'p1',
        sessionId: 's1',
        confirmed: true,
      }),
    ).toMatchObject({ ok: true, data: { removed: true, deletedEvents: 12 } });
    await expect(
      byChannel.get(IPC_CHANNELS.HISTORY_EXPORT_REPORT)?.(frame, {
        projectId: 'missing',
        mode: 'overview',
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'PROJECT_NOT_FOUND' },
    });
  });

  it('B-16/B-19: valida limit/offset inteiros, mapeia erros de memoria e rejeita parametros opcionais invalidos em skills', async () => {
    const project = {
      id: 'p1',
      name: 'Demo',
      rootPath: '/repos/demo',
      memoryLocation: 'project' as const,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    };
    const makeCodedError = (code: string) =>
      Object.assign(new Error(code), { code });
    const memoryReadMock = vi
      .fn()
      .mockImplementationOnce(() => {
        throw makeCodedError('MEMORY_NOT_INITIALIZED');
      })
      .mockImplementationOnce(() => {
        throw makeCodedError('NOT_A_FILE');
      })
      .mockImplementationOnce(() => {
        throw makeCodedError('PATH_OUTSIDE_ROOT');
      });
    const memoryWriteMock = vi
      .fn()
      .mockImplementationOnce(() => {
        throw makeCodedError('MEMORY_NOT_INITIALIZED');
      })
      .mockImplementationOnce(() => {
        throw makeCodedError('PATH_OUTSIDE_ROOT');
      });

    showOpenDialogMock.mockClear();

    registerIpcHandlers(
      {
        getSystemHealth: createUseCase(),
        findProjectById: (id) => (id === 'p1' ? project : null),
        memoryStore: {
          readDocument: memoryReadMock,
          writeDocument: memoryWriteMock,
        } as never,
        skillsStore: {
          transferSkill: vi.fn(),
          importSkillFromPath: vi.fn(),
        } as never,
        history: {
          getOverview: { execute: vi.fn() } as never,
          compareSessions: { execute: vi.fn() } as never,
          searchEvents: { execute: vi.fn() } as never,
          deleteSession: { execute: vi.fn() } as never,
          getStorageInfo: vi.fn(),
          exportReportToPath: vi.fn(),
          exportProjectJsonToPath: vi.fn(),
        },
      },
      { allowedFileUrl: ALLOWED_FILE_URL, platform: 'win32' },
    );

    const byChannel = new Map(
      handleMock.mock.calls.map((c) => [
        c[0] as string,
        c[1] as (
          event: { senderFrame: { url: string; parent: unknown } | null },
          ...args: unknown[]
        ) => unknown,
      ]),
    );
    const frame = { senderFrame: { url: ALLOWED_FILE_URL, parent: null } };

    // B-16: limit nao inteiro e offset acima do teto
    expect(
      byChannel.get(IPC_CHANNELS.HISTORY_SEARCH_EVENTS)?.(frame, {
        projectId: 'p1',
        limit: 12.5,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.HISTORY_SEARCH_EVENTS)?.(frame, {
        projectId: 'p1',
        offset: 1_000_000_001,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });

    // B-19: mapeamento de erros de memoria
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_READ_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'MEMORY.md',
      }),
    ).toMatchObject({ ok: false, error: { code: 'MEMORY_NOT_INITIALIZED' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_READ_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'dir',
      }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_A_FILE' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_READ_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: '../escape.md',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_WRITE_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: 'MEMORY.md',
        content: '# oi',
      }),
    ).toMatchObject({ ok: false, error: { code: 'MEMORY_NOT_INITIALIZED' } });
    expect(
      byChannel.get(IPC_CHANNELS.CONTEXT_WRITE_FILE)?.(frame, {
        scope: 'project',
        projectId: 'p1',
        relativePath: '../escape.md',
        content: '# oi',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });

    // B-19: skills:transfer e skills:import rejeitam campos opcionais invalidos (antes do dialog)
    expect(
      byChannel.get(IPC_CHANNELS.SKILLS_TRANSFER)?.(frame, {
        sourceScope: 'project',
        targetScope: 'global',
        projectId: 'p1',
        relativePath: 'ops/deploy/SKILL.md',
        mode: 'copy',
        targetCategory: '   ',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    await expect(
      byChannel.get(IPC_CHANNELS.SKILLS_IMPORT)?.(frame, {
        scope: 'global',
        category: '',
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENTS' },
    });
    expect(showOpenDialogMock).not.toHaveBeenCalled();
  });
});

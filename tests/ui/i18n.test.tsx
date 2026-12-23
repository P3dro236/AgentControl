// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { APP_LOCALE_STORAGE_KEY } from '../../src/core/domain/locale';
import { DEFAULT_USAGE_SETTINGS } from '../../src/core/domain/usage-settings';
import type {
  AgentControlBridge,
  SystemStatus,
} from '../../src/shared/ipc/contracts';

const HEALTHY_STATUS: SystemStatus = {
  appVersion: '0.1.0',
  checkedAt: '2026-12-20T00:00:00.000Z',
  platform: 'win32',
  runtime: { electron: '45.8.2', node: '24.22.3' },
  ipc: { contextIsolated: true, sandboxed: true },
  persistence: {
    engine: 'node:sqlite',
    journalMode: 'WAL',
    schemaVersion: 3,
    appliedMigrations: 3,
    healthy: true,
  },
};

function createBridge(
  overrides: Partial<AgentControlBridge> = {},
): AgentControlBridge {
  return {
    getSystemStatus: vi
      .fn()
      .mockResolvedValue({ ok: true, data: HEALTHY_STATUS }),
    listProjects: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    registerProject: vi.fn(),
    relocateProject: vi.fn(),
    pickDirectory: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { canceled: true } }),
    listSessions: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    queryEvents: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getSessionGraph: vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'SESSION_NOT_FOUND', message: 'missing' },
    }),
    getGraphLayout: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { layout: 'hierarchy' } }),
    setGraphLayout: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { layout: 'hierarchy' } }),
    getTheme: vi.fn().mockResolvedValue({ ok: true, data: { theme: 'dark' } }),
    setTheme: vi.fn().mockResolvedValue({ ok: true, data: { theme: 'dark' } }),
    getUsageOverview: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        filter: {},
        days: [],
        harnesses: [],
        models: [],
        projects: [],
        topSessions: [],
        sessionCount: 0,
      },
    }),
    getUsageSettings: vi.fn().mockResolvedValue({
      ok: true,
      data: { settings: DEFAULT_USAGE_SETTINGS, observedModels: [] },
    }),
    saveUsageSettings: vi.fn().mockImplementation(async (settings) => ({
      ok: true,
      data: { settings, observedModels: [] },
    })),
    getLocale: vi
      .fn()
      .mockResolvedValue({ ok: true, data: { locale: 'pt-BR' } }),
    setLocale: vi.fn().mockImplementation(async ({ locale }) => ({
      ok: true,
      data: { locale },
    })),
    listProjectFiles: vi.fn(),
    getProjectFileDiff: vi.fn(),
    getContextStatus: vi.fn(),
    setContextLocation: vi.fn(),
    initContextStructure: vi.fn(),
    readContextFile: vi.fn(),
    writeContextFile: vi.fn(),
    validateContextConsistency: vi.fn(),
    listSkills: vi.fn(),
    readSkill: vi.fn(),
    createSkill: vi.fn(),
    writeSkill: vi.fn(),
    duplicateSkill: vi.fn(),
    transferSkill: vi.fn(),
    deleteSkill: vi.fn(),
    importSkill: vi.fn(),
    exportSkill: vi.fn(),
    getSkillsTerminalState: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sessionId: null,
        status: 'idle',
        command: '',
        cwd: '',
        chunks: [],
        truncated: false,
      },
    }),
    runSkillsTerminal: vi.fn(),
    writeSkillsTerminalStdin: vi.fn(),
    cancelSkillsTerminal: vi.fn(),
    onSkillsTerminalEvent: vi.fn(() => () => {}),
    getCredentialsStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: { available: false, backend: 'none' },
    }),
    listCredentials: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    setCredential: vi.fn(),
    deleteCredential: vi.fn(),
    getAiConfig: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        config: {
          providerId: 'google-gemini',
          model: 'gemini-4-hydrogen',
          credentialKey: null,
          updatedAt: null,
        },
        providers: [],
        discoveredModels: {},
      },
    }),
    setAiConfig: vi.fn(),
    listAiModels: vi.fn(),
    generateSkillQuestions: vi.fn(),
    generateSkillMarkdown: vi.fn(),
    editMarkdownWithAi: vi.fn(),
    cancelAiRequest: vi.fn(),
    getIntegrationStatus: vi.fn(),
    previewIntegration: vi.fn(),
    configureIntegration: vi.fn(),
    syncIntegration: vi.fn(),
    uninstallIntegration: vi.fn(),
    getHistoryOverview: vi.fn(),
    compareHistorySessions: vi.fn(),
    searchHistoryEvents: vi.fn(),
    getHistoryStorageInfo: vi.fn(),
    deleteHistorySession: vi.fn(),
    exportHistoryReport: vi.fn(),
    exportHistoryProjectJson: vi.fn(),
    ...overrides,
  };
}

function setBridge(bridge: AgentControlBridge | undefined): void {
  Object.defineProperty(window, 'agentControl', {
    configurable: true,
    writable: true,
    value: bridge,
  });
}

describe('i18n UI switching and hydration', () => {
  beforeEach(() => {
    window.localStorage.removeItem(APP_LOCALE_STORAGE_KEY);
    document.documentElement.lang = 'pt-BR';
  });

  afterEach(() => {
    cleanup();
    setBridge(undefined);
    window.localStorage.removeItem(APP_LOCALE_STORAGE_KEY);
    document.documentElement.lang = 'pt-BR';
  });

  it('switches interface language from pt-BR to en-US in Options and persists in localStorage and IPC', async () => {
    const setLocaleMock = vi.fn().mockImplementation(async ({ locale }) => ({
      ok: true,
      data: { locale },
    }));
    setBridge(createBridge({ setLocale: setLocaleMock }));

    render(<App />);
    expect(document.documentElement.lang).toBe('pt-BR');
    expect(screen.getByRole('tab', { name: 'Fluxograma' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    const englishRadio = screen.getByRole('radio', { name: /English/i });
    const portugueseRadio = screen.getByRole('radio', {
      name: /Português \(Brasil\)/i,
    });
    expect((portugueseRadio as HTMLInputElement).checked).toBe(true);

    fireEvent.click(englishRadio);

    await waitFor(() => {
      expect(setLocaleMock).toHaveBeenCalledWith({ locale: 'en-US' });
    });
    expect(document.documentElement.lang).toBe('en-US');
    expect(window.localStorage.getItem(APP_LOCALE_STORAGE_KEY)).toBe('en-US');

    // Close Options modal so the main workspace is no longer inert/aria-hidden
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.getByRole('tab', { name: 'Graph' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Files & Diffs' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Memory' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Skills' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'History' })).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: 'Integration & Events' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Diagnostics' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Projects' })).toBeTruthy();
  });

  it('hydrates initial locale via getLocale() without clobbering an earlier manual selection', async () => {
    setBridge(
      createBridge({
        getLocale: vi
          .fn()
          .mockResolvedValue({ ok: true, data: { locale: 'en-US' } }),
      }),
    );

    const first = render(<App />);
    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en-US');
    });
    expect(window.localStorage.getItem(APP_LOCALE_STORAGE_KEY)).toBe('en-US');
    expect(screen.getByRole('tab', { name: 'Graph' })).toBeTruthy();
    first.unmount();

    // If user switches before async getLocale() resolves, preserve manual choice.
    window.localStorage.removeItem(APP_LOCALE_STORAGE_KEY);
    document.documentElement.lang = 'pt-BR';
    let resolveLocale: ((value: unknown) => void) | null = null;
    const pendingGetLocale = new Promise((resolve) => {
      resolveLocale = resolve;
    });
    setBridge(
      createBridge({
        getLocale: vi.fn().mockReturnValue(pendingGetLocale),
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    fireEvent.click(screen.getByRole('radio', { name: /English/i }));
    expect(document.documentElement.lang).toBe('en-US');

    await act(async () => {
      resolveLocale?.({ ok: true, data: { locale: 'pt-BR' } });
      await pendingGetLocale;
    });
    expect(document.documentElement.lang).toBe('en-US');
    expect(window.localStorage.getItem(APP_LOCALE_STORAGE_KEY)).toBe('en-US');
  });

  it('rolls back locale state, localStorage, and document lang if setLocale IPC fails', async () => {
    setBridge(
      createBridge({
        setLocale: vi.fn().mockResolvedValue({
          ok: false,
          error: { code: 'PREFERENCES_SET_ERROR', message: 'disk error' },
        }),
      }),
    );

    render(<App />);
    expect(document.documentElement.lang).toBe('pt-BR');

    fireEvent.click(screen.getByRole('button', { name: 'Opções' }));
    fireEvent.click(screen.getByRole('radio', { name: /English/i }));

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('pt-BR');
    });
    expect(window.localStorage.getItem(APP_LOCALE_STORAGE_KEY)).toBe('pt-BR');
  });
});

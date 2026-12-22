/**
 * @vitest-environment jsdom
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  SessionInsights,
  UsageSlice,
} from '../../src/core/domain/session-usage';
import { DEFAULT_USAGE_SETTINGS } from '../../src/core/domain/usage-settings';
import { SessionGraphCanvas } from '../../src/modules/graph/SessionGraphCanvas';
import { UsageSettingsSection } from '../../src/modules/settings/UsageSettingsSection';
import { UsagePanel } from '../../src/modules/usage';
import type {
  GraphActorNode,
  GraphTimelineItem,
  SessionGraphModel,
} from '../../src/shared/ipc/contracts';

const ROOT = 'sess-1';
const CHILD = 'filho-1';
const START = '2026-12-22T14:00:00.000Z';

function at(second: number): string {
  return new Date(Date.parse(START) + second * 1000).toISOString();
}

function slice(totalTokens: number, share: number, amount?: number) {
  return {
    inputTokens: totalTokens,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    totalTokens,
    responseCount: 1,
    fidelity: 'native',
    share,
    ...(amount !== undefined
      ? { cost: { amount, currency: 'USD', isPartial: false } }
      : {}),
  } satisfies UsageSlice;
}

function actor(id: string, label: string): GraphActorNode {
  return {
    id,
    kind: id === ROOT ? 'agent' : 'subagent',
    label,
    status: 'completed',
    fidelity: 'native',
    observedLate: false,
    firstSeenAt: START,
    lastSeenAt: START,
    messageSentCount: 0,
    messageReceivedCount: 0,
    touchedFileCount: 0,
    toolInvocationCount: 0,
    failedToolCount: 0,
    isActive: false,
  };
}

function event(index: number, change: Partial<GraphTimelineItem> = {}) {
  return {
    eventId: `e${index}`,
    occurredAt: at(index),
    type: 'tool.failed',
    actorId: ROOT,
    summary: 'Bash · failed',
    subject: 'Bash',
    fidelity: 'native',
    ...change,
  } satisfies GraphTimelineItem;
}

function insights(priced: boolean): SessionInsights {
  return {
    usage: {
      total: slice(1000, 1, priced ? 0.5 : undefined),
      agents: [
        {
          ...slice(750, 0.75, priced ? 0.4 : undefined),
          agentId: CHILD,
          isRoot: false,
          label: 'Corrigir frete',
        },
        {
          ...slice(250, 0.25, priced ? 0.1 : undefined),
          agentId: ROOT,
          isRoot: true,
        },
      ],
      models: [],
      turns: [],
      topSteps: [
        {
          ...slice(300, 0.3),
          id: 'usage:1',
          agentId: CHILD,
          agentLabel: 'Corrigir frete',
          occurredAt: at(3),
          toolCalls: ['Edit · src/shipping.ts'],
          eventId: 'c1',
        },
      ],
      agentsWithoutData: 1,
    },
    loops: [
      {
        id: 'loop-raiz',
        kind: 'repeated-failure',
        agentId: ROOT,
        startedAt: at(100),
        endedAt: at(102),
        repetitions: 3,
        subjects: ['npm test'],
        eventIds: ['e100', 'e101', 'e102'],
      },
      {
        id: 'loop-filho',
        kind: 'repeated-edit',
        agentId: CHILD,
        agentLabel: 'Corrigir frete',
        startedAt: at(3),
        endedAt: at(9),
        repetitions: 4,
        subjects: ['src/shipping.ts'],
        eventIds: ['c1', 'c2'],
      },
    ],
  };
}

function graph(change: Partial<SessionGraphModel> = {}): SessionGraphModel {
  return {
    projectId: 'proj-1',
    session: {
      id: ROOT,
      projectId: 'proj-1',
      harness: 'claude-code',
      status: 'completed',
      startedAt: START,
      observedLate: false,
      firstEventAt: START,
      lastEventAt: at(120),
      eventCount: 120,
      createdAt: START,
      updatedAt: START,
    },
    state: 'complete',
    incompleteDataReasons: [],
    actors: [actor(ROOT, 'Agente'), actor(CHILD, 'Corrigir frete')],
    tools: [],
    messages: [],
    edges: [],
    fileChanges: [],
    timeline: Array.from({ length: 120 }, (_, index) => event(index)),
    insights: insights(false),
    ...change,
  } as SessionGraphModel;
}

function renderPanel(
  model: SessionGraphModel,
  focusedEventId: string | null = null,
) {
  const handlers = {
    onFocusEvent: vi.fn(),
    onSelect: vi.fn(),
    onOpenSession: vi.fn(),
    onOpenSettings: vi.fn(),
    onClose: vi.fn(),
  };
  render(
    <UsagePanel graph={model} focusedEventId={focusedEventId} {...handlers} />,
  );
  return handlers;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'agentControl');
});

describe('selo de consumo no grafo', () => {
  const renderCanvas = (model: SessionGraphModel) =>
    render(
      <SessionGraphCanvas
        graph={model}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

  it('mostra tokens, parcela e, só com preço, o custo de cada agente', () => {
    const { unmount } = renderCanvas(graph());
    const texts = () =>
      [...document.querySelectorAll('.graph-actor-usage')].map(
        ({ textContent }) => textContent?.replaceAll('\u00a0', ' '),
      );
    expect(texts().sort()).toEqual(['250 tokens · 25%', '750 tokens · 75%']);
    unmount();
    renderCanvas(graph({ insights: insights(true) }));
    expect(texts().sort()).toEqual([
      '250 · 25%',
      '750 · 75%',
      '≈ US$ 0,10',
      '≈ US$ 0,40',
    ]);
  });

  it('não inventa um selo sem dado de consumo', () => {
    renderCanvas(graph({ insights: { loops: [] } }));
    expect(document.querySelector('.graph-actor-usage')).toBeNull();
    expect(document.querySelector('.graph-actor-usage-fill')).toBeNull();
  });
});

describe('UsagePanel', () => {
  it('ordena agentes e passos e leva cada linha ao lugar certo', () => {
    const handlers = renderPanel(graph());
    expect(screen.getByText('1.000 tokens')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /750 · 75%/ }));
    expect(handlers.onSelect).toHaveBeenCalledWith({
      kind: 'actor',
      id: CHILD,
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Edit · src\/shipping\.ts/ }),
    );
    expect(handlers.onOpenSession).toHaveBeenCalledWith(CHILD, 'c1');
    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar preços por modelo' }),
    );
    expect(handlers.onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('clicar em um loop pula para o evento, na sessão do agente que repetiu', () => {
    const handlers = renderPanel(graph());
    fireEvent.click(
      screen.getByRole('button', { name: /Mesmo erro, 3 vezes/ }),
    );
    expect(handlers.onFocusEvent).toHaveBeenCalledWith('e100');
    fireEvent.click(screen.getByRole('button', { name: /Mesmo arquivo, 4/ }));
    expect(handlers.onOpenSession).toHaveBeenCalledWith(CHILD, 'c1');
  });

  it('abre a linha do tempo no evento em foco e destaca o trecho', () => {
    renderPanel(graph(), 'e100');
    const focused = document.querySelector('.usage-event--focused');
    expect(focused).toBe(document.activeElement);
    expect(focused?.textContent).toContain('Bash · falhou');
    expect(document.querySelectorAll('.usage-event--loop')).toHaveLength(3);
    fireEvent.click(
      screen.getByRole('button', { name: /Mostrar anteriores \(95\)/ }),
    );
    expect(
      screen.getByRole('button', { name: /Mostrar anteriores \(35\)/ }),
    ).toBeTruthy();
  });

  it('sem medição diz "sem dado", nunca zero', () => {
    renderPanel(graph({ insights: { loops: [] } }));
    expect(screen.getByText('Sem dado de consumo')).toBeTruthy();
    expect(screen.queryByText(/^0 tokens/)).toBeNull();
    expect(
      screen.getByText('Nenhum trecho repetitivo encontrado.'),
    ).toBeTruthy();
  });

  it('fecha com Escape', () => {
    const { onClose } = renderPanel(graph());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('UsageSettingsSection', () => {
  function stubBridge() {
    const saveUsageSettings = vi.fn(async (settings: unknown) => ({
      ok: true,
      data: { settings, observedModels: ['modelo-a'] },
    }));
    Object.defineProperty(window, 'agentControl', {
      configurable: true,
      value: {
        getUsageSettings: async () => ({
          ok: true,
          data: {
            settings: DEFAULT_USAGE_SETTINGS,
            observedModels: ['modelo-a'],
          },
        }),
        saveUsageSettings,
      },
    });
    return saveUsageSettings;
  }

  it('começa sem preços, aceita vírgula decimal e salva só o que foi preenchido', async () => {
    const save = stubBridge();
    const onSaved = vi.fn();
    render(<UsageSettingsSection open onSaved={onSaved} />);
    const row = await screen.findByRole('group', { name: 'modelo-a' });
    const [input, output] = within(row).getAllByRole('textbox');
    if (!input || !output) {
      throw new Error('Campos de preço ausentes.');
    }
    expect((input as HTMLInputElement).value).toBe('');
    fireEvent.change(input, { target: { value: '0,5' } });
    fireEvent.change(output, { target: { value: '2' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Salvar consumo e loops' }),
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({
      ...DEFAULT_USAGE_SETTINGS,
      prices: [
        { model: 'modelo-a', inputPerMillion: 0.5, outputPerMillion: 2 },
      ],
    });
  });

  it('não salva um preço incompleto', async () => {
    const save = stubBridge();
    render(<UsageSettingsSection open />);
    const row = await screen.findByRole('group', { name: 'modelo-a' });
    const [input] = within(row).getAllByRole('textbox');
    if (!input) {
      throw new Error('Campo de preço ausente.');
    }
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Salvar consumo e loops' }),
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });
});

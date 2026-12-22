// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectFilesPanel } from '../../src/modules/files/ProjectFilesPanel';
import { GraphInspectorPanel } from '../../src/modules/graph/GraphInspectorPanel';
import { SessionGraphCanvas } from '../../src/modules/graph/SessionGraphCanvas';
import { ProjectsRail } from '../../src/modules/projects/ProjectsRail';
import type {
  ProjectFileDiff,
  ProjectFileTree,
  ProjectRecord,
  SessionGraphModel,
  SessionRecord,
} from '../../src/shared/ipc/contracts';

function createGraphFixture(): SessionGraphModel {
  return {
    projectId: 'proj-1',
    session: {
      id: 'sess-1',
      projectId: 'proj-1',
      harness: 'antigravity',
      title: 'Sessão de Refatoração',
      status: 'running',
      startedAt: '2026-12-18T10:00:00.000Z',
      observedLate: false,
      firstEventAt: '2026-12-18T10:00:00.000Z',
      lastEventAt: '2026-12-18T10:05:00.000Z',
      eventCount: 5,
      createdAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T10:05:00.000Z',
    },
    state: 'active',
    incompleteDataReasons: [],
    isTruncated: false,
    actors: [
      {
        id: 'agent-1',
        kind: 'agent',
        label: 'Coordinator',
        sublabel: 'gemini-2.5-pro',
        status: 'running',
        phase: 'execução',
        fidelity: 'native',
        isActive: true,
        observedLate: false,
        firstSeenAt: '2026-12-18T10:00:00.000Z',
        lastSeenAt: '2026-12-18T10:05:00.000Z',
        messageSentCount: 1,
        messageReceivedCount: 0,
        toolInvocationCount: 2,
        failedToolCount: 0,
        touchedFileCount: 1,
      },
      {
        id: 'sub-1',
        kind: 'subagent',
        label: 'Reviewer',
        parentAgentId: 'agent-1',
        status: 'completed',
        phase: 'revisão',
        fidelity: 'native',
        isActive: false,
        observedLate: false,
        firstSeenAt: '2026-12-18T10:01:00.000Z',
        lastSeenAt: '2026-12-18T10:04:00.000Z',
        messageSentCount: 0,
        messageReceivedCount: 1,
        toolInvocationCount: 0,
        failedToolCount: 0,
        touchedFileCount: 0,
      },
    ],
    tools: [
      {
        id: 'tool-1',
        agentId: 'agent-1',
        toolName: 'run_tests',
        invocationCount: 2,
        runningCount: 0,
        succeededCount: 2,
        failedCount: 0,
        latestStatus: 'succeeded',
        lastInvokedAt: '2026-12-18T10:03:00.000Z',
        fidelity: 'native',
        invocations: [
          {
            id: 'inv-1',
            eventId: 'ev-tool-1',
            agentId: 'agent-1',
            toolName: 'run_tests',
            status: 'succeeded',
            startedAt: '2026-12-18T10:02:00.000Z',
            completedAt: '2026-12-18T10:03:00.000Z',
            exitCode: 0,
            commandLine: 'npm run test',
            fidelity: 'native',
          },
        ],
      },
    ],
    edges: [
      {
        id: 'edge-1',
        fromNodeId: 'agent-1',
        toNodeId: 'sub-1',
        hasOppositePair: false,
        isReturnFlow: false,
        hasDelegation: true,
        messageCount: 1,
        latestAt: '2026-12-18T10:01:00.000Z',
        isActive: true,
        fidelity: 'native',
        previewText: 'Delegar revisão',
        messageIds: ['msg-1'],
      },
    ],
    messages: [
      {
        id: 'msg-1',
        eventId: 'ev-msg-1',
        fromNodeId: 'agent-1',
        toNodeId: 'sub-1',
        direction: 'outbound',
        kind: 'delegation',
        occurredAt: '2026-12-18T10:01:00.000Z',
        visibility: 'full',
        content: 'Validar cobertura dos testes de UI.',
        fidelity: 'native',
      },
    ],
    fileChanges: [
      {
        id: 'fc-1',
        eventId: 'ev-fc-1',
        path: '/repo/src/index.ts',
        relativePath: 'src/index.ts',
        isExternalPath: false,
        change: 'modified',
        source: 'harness',
        sessionId: 'sess-1',
        agentId: 'agent-1',
        occurredAt: '2026-12-18T10:02:30.000Z',
        fidelity: 'native',
      },
    ],
    timeline: [
      {
        eventId: 'ev-msg-1',
        occurredAt: '2026-12-18T10:01:00.000Z',
        type: 'message.sent',
        actorId: 'agent-1',
        summary: 'Delegação enviada para Reviewer',
        fidelity: 'native',
      },
    ],
  };
}

function createProjectFixture(): ProjectRecord {
  return {
    id: 'proj-1',
    name: 'AgentControl',
    rootPath: '/repo',
    memoryLocation: 'project',
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
}

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  // jsdom v31 retorna true para prefers-reduced-motion: no-preference; força modo síncrono por padrão nos testes base.
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion: reduce'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  delete (window as { agentControl?: unknown }).agentControl;
  window.localStorage?.clear();
});

describe('SessionGraphCanvas', () => {
  it('renders unslop empty state and triggers onOpenIntegration', () => {
    const onOpenIntegration = vi.fn();

    render(
      <SessionGraphCanvas
        graph={null}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
        onOpenIntegration={onOpenIntegration}
      />,
    );

    expect(
      screen.getByText(
        'Nenhuma sessão selecionada. Escolha uma na barra lateral ou conecte uma integração.',
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir integração' }));
    expect(onOpenIntegration).toHaveBeenCalledTimes(1);
  });

  it('renders actors and edges without floating tool pills and dispatches onSelect on click', () => {
    const graph = createGraphFixture();
    const onSelect = vi.fn();

    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={onSelect}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const agentNode = screen.getByRole('button', {
      name: 'Agente Coordinator',
    });
    const subagentNode = screen.getByRole('button', {
      name: 'Subagente Reviewer',
    });
    // Comandos/ferramentas não ficam expostos como pílulas flutuantes no canvas.
    expect(
      screen.queryByRole('button', {
        name: 'Ferramenta run_tests, 2 invocações',
      }),
    ).toBeNull();
    expect(document.querySelector('.graph-tool')).toBeNull();
    expect(document.querySelector('.graph-tether')).toBeNull();

    const edgeNode = screen.getByRole('button', {
      name: 'Conexão delegação · 1 de agent-1 para sub-1',
    });

    fireEvent.click(agentNode);
    expect(onSelect).toHaveBeenNthCalledWith(1, {
      kind: 'actor',
      id: 'agent-1',
    });

    fireEvent.click(subagentNode);
    expect(onSelect).toHaveBeenNthCalledWith(2, {
      kind: 'actor',
      id: 'sub-1',
    });

    fireEvent.click(edgeNode);
    expect(onSelect).toHaveBeenNthCalledWith(3, {
      kind: 'edge',
      id: 'edge-1',
      fromNodeId: 'agent-1',
      toNodeId: 'sub-1',
    });
  });

  it('handles zoom controls, layout switching and clear selection', () => {
    const graph = createGraphFixture();
    const onChangeLayout = vi.fn();
    const onClearSession = vi.fn();

    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={onChangeLayout}
        onRefresh={vi.fn()}
        onClearSession={onClearSession}
      />,
    );

    const zoomInBtn = screen.getByRole('button', { name: 'Aumentar zoom' });
    const zoomOutBtn = screen.getByRole('button', { name: 'Diminuir zoom' });
    const resetZoomBtn = screen.getByRole('button', {
      name: 'Resetar zoom para 100%',
    });
    const fitBtn = screen.getByRole('button', {
      name: 'Ajustar grafo à tela',
    });

    expect(resetZoomBtn.textContent).toBe('100%');

    fireEvent.click(zoomInBtn);
    expect(resetZoomBtn.textContent).toBe('115%');

    fireEvent.click(zoomOutBtn);
    expect(resetZoomBtn.textContent).toBe('100%');

    fireEvent.click(zoomOutBtn);
    expect(resetZoomBtn.textContent).toBe('85%');

    fireEvent.click(resetZoomBtn);
    expect(resetZoomBtn.textContent).toBe('100%');

    const activeCanvas = screen.getByTestId('graph-active-canvas');
    Object.defineProperty(activeCanvas, 'clientWidth', {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(activeCanvas, 'clientHeight', {
      configurable: true,
      value: 600,
    });

    fireEvent.click(fitBtn);
    expect(resetZoomBtn.textContent).not.toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Radial' }));
    expect(onChangeLayout).toHaveBeenCalledWith('radial');

    fireEvent.click(screen.getByRole('button', { name: 'Hierárquico' }));
    expect(onChangeLayout).toHaveBeenCalledWith('hierarchy');

    fireEvent.click(screen.getByRole('button', { name: 'Limpar seleção' }));
    expect(onClearSession).toHaveBeenCalledTimes(1);
  });

  it('preserva clique nativo sem pointer capture no pointerdown, arrasta com snap/Alt e restaura via Reorganizar', () => {
    const graph = createGraphFixture();
    const onSelect = vi.fn();

    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={onSelect}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('graph-active-canvas');
    const setCaptureSpy = vi.fn();
    const hasCaptureSpy = vi.fn().mockReturnValue(true);
    const releaseCaptureSpy = vi.fn();
    Object.defineProperty(canvas, 'setPointerCapture', {
      configurable: true,
      value: setCaptureSpy,
    });
    Object.defineProperty(canvas, 'hasPointerCapture', {
      configurable: true,
      value: hasCaptureSpy,
    });
    Object.defineProperty(canvas, 'releasePointerCapture', {
      configurable: true,
      value: releaseCaptureSpy,
    });

    const agentNode = screen.getByRole('button', {
      name: 'Agente Coordinator',
    });
    const subNode = screen.getByRole('button', {
      name: 'Subagente Reviewer',
    });
    const snapBtn = screen.getByRole('button', {
      name: 'Alinhar cards à grade',
    });
    const resetBtn = screen.getByRole('button', { name: 'Reorganizar cards' });
    const getRectX = (node: Element = agentNode) =>
      Number(node.querySelector('rect.graph-actor-rect')?.getAttribute('x'));
    const getRectY = (node: Element = agentNode) =>
      Number(node.querySelector('rect.graph-actor-rect')?.getAttribute('y'));

    const initialX = getRectX();
    const initialY = getRectY();
    const initialSubX = getRectX(subNode);
    const initialSubY = getRectY(subNode);
    expect((resetBtn as HTMLButtonElement).disabled).toBe(true);
    // Padrão estilo Obsidian: movimento livre (grade desligada).
    expect(snapBtn.getAttribute('aria-pressed')).toBe('false');

    // Clique simples: NAO deve chamar setPointerCapture nem mover o card.
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 7,
      clientX: 100,
      clientY: 100,
    });
    expect(setCaptureSpy).not.toHaveBeenCalled();
    fireEvent.pointerUp(agentNode, {
      pointerId: 7,
      clientX: 101,
      clientY: 100,
    });
    fireEvent.click(agentNode);
    expect(onSelect).toHaveBeenCalledWith({ kind: 'actor', id: 'agent-1' });
    expect(getRectX()).toBe(initialX);
    onSelect.mockClear();

    // Arraste livre (sem snap fixo de 16px/24px): captura apenas ao ultrapassar o limiar.
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    });
    expect(setCaptureSpy).not.toHaveBeenCalled();
    fireEvent.pointerMove(agentNode, {
      pointerId: 1,
      clientX: 123,
      clientY: 117,
    });
    expect(setCaptureSpy).toHaveBeenCalledWith(1);
    fireEvent.pointerUp(agentNode, {
      pointerId: 1,
      clientX: 123,
      clientY: 117,
    });
    fireEvent.click(agentNode);

    const freeX = getRectX();
    const freeY = getRectY();
    expect(freeX).toBe(initialX + 23);
    expect(freeY).toBe(initialY + 17);
    expect(onSelect).not.toHaveBeenCalled();
    expect(releaseCaptureSpy).toHaveBeenCalledWith(1);
    expect((resetBtn as HTMLButtonElement).disabled).toBe(false);
    expect(
      window.localStorage.getItem('agent-control:graph-positions:v1'),
    ).toBeTruthy();

    // Arraste com Shift trava no eixo dominante (horizontal neste caso).
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 2,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(agentNode, {
      pointerId: 2,
      clientX: 130,
      clientY: 108,
      shiftKey: true,
    });
    fireEvent.pointerUp(agentNode, {
      pointerId: 2,
      clientX: 130,
      clientY: 108,
      shiftKey: true,
    });
    expect(getRectX()).toBe(freeX + 30);
    expect(getRectY()).toBe(freeY);

    // Ativa Grade (24px) e verifica que Shift trava o eixo Y sem arredondar o eixo bloqueado.
    fireEvent.click(snapBtn);
    expect(snapBtn.getAttribute('aria-pressed')).toBe('true');
    const yBeforeShiftGrid = getRectY();
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 3,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(agentNode, {
      pointerId: 3,
      clientX: 130,
      clientY: 111,
      shiftKey: true,
    });
    fireEvent.pointerUp(agentNode, {
      pointerId: 3,
      clientX: 130,
      clientY: 111,
      shiftKey: true,
    });
    expect(getRectY()).toBe(yBeforeShiftGrid);
    const snappedX = getRectX();
    expect(snappedX % 24).toBe(0);

    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 4,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(agentNode, {
      pointerId: 4,
      clientX: 107,
      clientY: 103,
      altKey: true,
    });
    fireEvent.pointerUp(agentNode, {
      pointerId: 4,
      clientX: 107,
      clientY: 103,
      altKey: true,
    });
    expect(getRectX()).toBe(snappedX + 7);

    // Colisao em tempo real: arrastar Coordinator sobre Reviewer empurra Reviewer para longe.
    fireEvent.click(snapBtn);
    const currX = getRectX();
    const currY = getRectY();
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 5,
      clientX: currX,
      clientY: currY,
    });
    fireEvent.pointerMove(agentNode, {
      pointerId: 5,
      clientX: initialSubX,
      clientY: initialSubY,
    });
    expect(subNode.classList.contains('graph-actor--collided')).toBe(true);
    expect(
      getRectX(subNode) !== initialSubX || getRectY(subNode) !== initialSubY,
    ).toBe(true);
    fireEvent.pointerUp(agentNode, {
      pointerId: 5,
      clientX: initialSubX,
      clientY: initialSubY,
    });
    expect(subNode.classList.contains('graph-actor--collided')).toBe(false);

    // Reorganizar restaura coordenadas originais de ambos os cards.
    fireEvent.click(resetBtn);
    expect(getRectX()).toBe(initialX);
    expect(getRectX(subNode)).toBe(initialSubX);
    expect((resetBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it('controla poluicao visual dos conectores nos modos Limpo, Foco e Todos, badge compacto, portas e alterna Grade', () => {
    const base = createGraphFixture();
    const firstEdge = base.edges[0];
    if (!firstEdge) {
      throw new Error('Fixture precisa de ao menos uma aresta');
    }
    const graph: SessionGraphModel = {
      ...base,
      edges: [
        {
          ...firstEdge,
          messageCount: 3,
          hasOppositePair: true,
        },
        {
          id: 'edge-return',
          fromNodeId: 'sub-1',
          toNodeId: 'agent-1',
          hasOppositePair: true,
          isReturnFlow: true,
          hasDelegation: false,
          messageCount: 1,
          latestAt: '2026-12-18T10:04:00.000Z',
          isActive: false,
          fidelity: 'native',
          messageIds: ['msg-2'],
        },
      ],
    };

    const { rerender } = render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const cleanBtn = screen.getByRole('button', { name: 'Limpo' });
    const focusBtn = screen.getByRole('button', { name: 'Foco' });
    const allBtn = screen.getByRole('button', { name: 'Todos' });
    const snapBtn = screen.getByRole('button', {
      name: 'Alinhar cards à grade',
    });
    const returnEdge = screen.getByRole('button', {
      name: 'Conexão retorno · 1 de sub-1 para agent-1',
    });

    // Padrão Limpo: omite pílula de rótulo, exibe apenas badge numérico compacto quando messageCount > 1.
    expect(cleanBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('delegação · 3')).toBeNull();
    expect(screen.getByText('3')).toBeTruthy();

    // Hover sobre o ator revela rótulo completo e portas magnéticas.
    const agentNode = screen.getByRole('button', {
      name: 'Agente Coordinator',
    });
    fireEvent.pointerEnter(agentNode);
    expect(screen.getByText('delegação · 3')).toBeTruthy();
    expect(
      document.querySelectorAll('.graph-edge-port').length,
    ).toBeGreaterThan(0);
    fireEvent.pointerLeave(agentNode);
    expect(screen.queryByText('delegação · 3')).toBeNull();

    // Modo Todos exibe todos os rótulos imediatamente.
    fireEvent.click(allBtn);
    expect(allBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('delegação · 3')).toBeTruthy();
    expect(screen.getByText('retorno · 1')).toBeTruthy();

    // Modo Foco atenua arestas de retorno / não-delegação sem foco ativo.
    fireEvent.click(focusBtn);
    expect(focusBtn.getAttribute('aria-pressed')).toBe('true');
    expect(returnEdge.classList.contains('graph-edge--faded')).toBe(true);
    expect(screen.queryByText('retorno · 1')).toBeNull();

    // Selecionar aresta de retorno marca aria-pressed e aplica seta forward (terracota).
    rerender(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={{
          kind: 'edge',
          id: 'edge-return',
          fromNodeId: 'sub-1',
          toNodeId: 'agent-1',
        }}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    expect(returnEdge.getAttribute('aria-pressed')).toBe('true');
    const selectedReturnPath = returnEdge.querySelector('path.graph-edge-path');
    expect(selectedReturnPath?.getAttribute('marker-end')).toContain(
      'arrow-forward',
    );

    // Toggle da grade de snap (padrao desligado: movimento livre estilo Obsidian).
    expect(snapBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(snapBtn);
    expect(snapBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('executa zoom ancorado ao cursor sem duplicacao em StrictMode e faz auto-fit apos loading', () => {
    const graph = createGraphFixture();
    const { rerender } = render(
      <StrictMode>
        <SessionGraphCanvas
          graph={null}
          loading={true}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />
      </StrictMode>,
    );

    // Quando loading encerra e o canvas monta, zoom/pan sao inicializados normalmente.
    rerender(
      <StrictMode>
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />
      </StrictMode>,
    );

    const canvas = screen.getByTestId('graph-active-canvas');
    Object.defineProperty(canvas, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 600,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    act(() => {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: -100,
          clientX: 400,
          clientY: 300,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const resetZoomBtn = screen.getByRole('button', {
      name: 'Resetar zoom para 100%',
    });
    expect(resetZoomBtn.textContent).toBe('115%');
    // Em scale 1 -> 1.15 ancorado em (400, 300): pan.x = 400 - 400*1.15 = -60, pan.y = 300 - 300*1.15 = -45.
    const worldGroup = canvas.querySelector('svg > g');
    expect(worldGroup?.getAttribute('transform')).toBe(
      'translate(-60, -45) scale(1.15)',
    );
  });

  it('suporta micro-scroll continuo de trackpad (deltaY = -8) sem perda por arredondamento', () => {
    const graph = createGraphFixture();
    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('graph-active-canvas');
    Object.defineProperty(canvas, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 600,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    act(() => {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: -8,
          clientX: 400,
          clientY: 300,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const worldGroup = canvas.querySelector('svg > g');
    const transform = worldGroup?.getAttribute('transform') ?? '';
    const scaleMatch = /scale\(([\d.]+)\)/.exec(transform);
    const scale1 = Number(scaleMatch?.[1] ?? '0');
    expect(scale1).toBeGreaterThan(1.01);
    expect(scale1).toBeLessThan(1.02);

    act(() => {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: -8,
          clientX: 400,
          clientY: 300,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const transform2 = worldGroup?.getAttribute('transform') ?? '';
    const scaleMatch2 = /scale\(([\d.]+)\)/.exec(transform2);
    const scale2 = Number(scaleMatch2?.[1] ?? '0');
    expect(scale2).toBeGreaterThan(scale1);
  });

  it('preserva spotlight durante o drag mesmo apos pointerLeave no <g> do ator', () => {
    const base = createGraphFixture();
    const graph: SessionGraphModel = {
      ...base,
      actors: [
        ...base.actors,
        {
          id: 'isolated-1',
          kind: 'subagent',
          label: 'Isolated',
          status: 'idle',
          fidelity: 'native',
          isActive: false,
          observedLate: false,
          firstSeenAt: '2026-12-18T10:02:00.000Z',
          lastSeenAt: '2026-12-18T10:02:00.000Z',
          messageSentCount: 0,
          messageReceivedCount: 0,
          toolInvocationCount: 0,
          failedToolCount: 0,
          touchedFileCount: 0,
        },
      ],
    };

    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('graph-active-canvas');
    Object.defineProperty(canvas, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(canvas, 'hasPointerCapture', {
      configurable: true,
      value: vi.fn().mockReturnValue(true),
    });
    Object.defineProperty(canvas, 'releasePointerCapture', {
      configurable: true,
      value: vi.fn(),
    });

    const agentNode = screen.getByRole('button', {
      name: 'Agente Coordinator',
    });
    const isolatedNode = screen.getByRole('button', {
      name: 'Subagente Isolated',
    });

    // Drag no ator: pointerLeave nao pode apagar o spotlight.
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 11,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(agentNode, {
      pointerId: 11,
      clientX: 120,
      clientY: 110,
    });
    fireEvent.pointerLeave(agentNode);
    expect(agentNode.classList.contains('graph-actor--spotlight')).toBe(true);
    expect(isolatedNode.classList.contains('graph-actor--dimmed')).toBe(true);
    fireEvent.pointerUp(agentNode, {
      pointerId: 11,
      clientX: 120,
      clientY: 110,
    });
  });

  it('ativa classe graph-svg--lod-compact abaixo de 0.58 preservando graph-actor--spotlight', () => {
    const graph = createGraphFixture();
    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('graph-active-canvas');
    const svg = canvas.querySelector('svg');
    const zoomOutBtn = screen.getByRole('button', { name: 'Diminuir zoom' });
    const agentNode = screen.getByRole('button', {
      name: 'Agente Coordinator',
    });

    expect(svg?.classList.contains('graph-svg--lod-compact')).toBe(false);

    // 1.0 -> 0.85 -> 0.70 -> 0.55 (< 0.58)
    fireEvent.click(zoomOutBtn);
    fireEvent.click(zoomOutBtn);
    fireEvent.click(zoomOutBtn);
    expect(svg?.classList.contains('graph-svg--lod-compact')).toBe(true);

    fireEvent.pointerEnter(agentNode);
    expect(agentNode.classList.contains('graph-actor--spotlight')).toBe(true);
    fireEvent.pointerLeave(agentNode);
    expect(agentNode.classList.contains('graph-actor--spotlight')).toBe(false);
  });

  function setupInteractiveMotionEnv(initialNowMs = 1000) {
    const origMatchMedia = window.matchMedia;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('no-preference'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    let nowMs = initialNowMs;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRafId = 1;
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId;
      nextRafId += 1;
      rafQueue.push({ id, cb });
      return id;
    });
    window.cancelAnimationFrame = vi.fn((id: number) => {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) {
        rafQueue.splice(idx, 1);
      }
    });

    const mockPointerCapture = (el: Element) => {
      Object.defineProperty(el, 'setPointerCapture', {
        configurable: true,
        value: vi.fn(),
      });
      Object.defineProperty(el, 'hasPointerCapture', {
        configurable: true,
        value: vi.fn().mockReturnValue(true),
      });
      Object.defineProperty(el, 'releasePointerCapture', {
        configurable: true,
        value: vi.fn(),
      });
    };

    const flushRaf = (maxFrames = 160): number => {
      let frames = 0;
      act(() => {
        while (rafQueue.length > 0 && frames < maxFrames) {
          const item = rafQueue.shift();
          if (!item) {
            break;
          }
          nowMs += 1000 / 60;
          item.cb(nowMs);
          frames += 1;
        }
      });
      return frames;
    };

    return {
      advanceTime: (ms: number) => {
        nowMs += ms;
      },
      pendingFrames: () => rafQueue.length,
      mockPointerCapture,
      flushRaf,
      restore: () => {
        Object.defineProperty(window, 'matchMedia', {
          configurable: true,
          writable: true,
          value: origMatchMedia,
        });
        window.requestAnimationFrame = origRaf;
        window.cancelAnimationFrame = origCancelRaf;
      },
    };
  }

  it('executa ciclo completo flick -> rAF -> sleep e persiste em localStorage com movimento interativo ativo', () => {
    const env = setupInteractiveMotionEnv(1000);
    try {
      const graph = createGraphFixture();
      render(
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );

      env.mockPointerCapture(screen.getByTestId('graph-active-canvas'));
      const agentNode = screen.getByRole('button', {
        name: 'Agente Coordinator',
      });
      const getRectX = () =>
        Number(
          agentNode.querySelector('rect.graph-actor-rect')?.getAttribute('x'),
        );
      const initialX = getRectX();

      fireEvent.pointerDown(agentNode, {
        button: 0,
        pointerId: 21,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(16);
      fireEvent.pointerMove(agentNode, {
        pointerId: 21,
        clientX: 180,
        clientY: 100,
      });
      env.advanceTime(10);
      fireEvent.pointerMove(agentNode, {
        pointerId: 21,
        clientX: 240,
        clientY: 100,
      });
      const releaseX = getRectX();
      expect(releaseX).toBeGreaterThan(initialX);

      env.advanceTime(8);
      fireEvent.pointerUp(agentNode, {
        pointerId: 21,
        clientX: 240,
        clientY: 100,
      });

      const frames = env.flushRaf();
      expect(frames).toBeGreaterThan(1);
      expect(env.pendingFrames()).toBe(0);
      expect(getRectX()).toBeGreaterThan(releaseX);

      const storedRaw = window.localStorage.getItem(
        'agent-control:graph-positions:v1',
      );
      expect(storedRaw).toBeTruthy();
      const stored = JSON.parse(storedRaw ?? '{}') as Record<
        string,
        Record<string, { x: number; y: number }>
      >;
      const savedAgent = stored['sess-1:hierarchy']?.['actor:agent-1'];
      expect(savedAgent).toBeDefined();
      expect(savedAgent?.x ?? 0).toBeGreaterThan(releaseX);
    } finally {
      env.restore();
    }
  });

  it('permite inercia em flick solto sobre guia de alinhamento com snapEnabled = false', () => {
    const env = setupInteractiveMotionEnv(2000);
    try {
      const graph = createGraphFixture();
      render(
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );

      env.mockPointerCapture(screen.getByTestId('graph-active-canvas'));
      const agentNode = screen.getByRole('button', {
        name: 'Agente Coordinator',
      });
      const subNode = screen.getByRole('button', {
        name: 'Subagente Reviewer',
      });
      const getRectX = (node: Element) =>
        Number(node.querySelector('rect.graph-actor-rect')?.getAttribute('x'));
      const getRectY = (node: Element) =>
        Number(node.querySelector('rect.graph-actor-rect')?.getAttribute('y'));

      const startX = getRectX(agentNode);
      const startY = getRectY(agentNode);
      const targetAlignedX = getRectX(subNode);

      fireEvent.pointerDown(agentNode, {
        button: 0,
        pointerId: 31,
        clientX: startX,
        clientY: startY,
      });
      env.advanceTime(12);
      fireEvent.pointerMove(agentNode, {
        pointerId: 31,
        clientX: targetAlignedX - 120,
        clientY: startY,
      });
      env.advanceTime(12);
      fireEvent.pointerMove(agentNode, {
        pointerId: 31,
        clientX: targetAlignedX,
        clientY: startY,
      });
      expect(
        document.querySelectorAll('.graph-alignment-guide').length,
      ).toBeGreaterThan(0);

      const releaseX = getRectX(agentNode);
      env.advanceTime(85);
      fireEvent.pointerUp(agentNode, {
        pointerId: 31,
        clientX: targetAlignedX,
        clientY: startY,
      });

      env.flushRaf();
      expect(getRectX(agentNode)).toBeGreaterThan(releaseX);
    } finally {
      env.restore();
    }
  });

  it('preserva posicao do card durante rerender de graph no meio de arraste/glide (ALTO #1)', () => {
    const env = setupInteractiveMotionEnv(3000);
    try {
      const graph1 = createGraphFixture();
      const { rerender } = render(
        <SessionGraphCanvas
          graph={graph1}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );

      env.mockPointerCapture(screen.getByTestId('graph-active-canvas'));
      const agentNode = screen.getByRole('button', {
        name: 'Agente Coordinator',
      });
      const getRectX = () =>
        Number(
          agentNode.querySelector('rect.graph-actor-rect')?.getAttribute('x'),
        );
      const initialX = getRectX();

      fireEvent.pointerDown(agentNode, {
        button: 0,
        pointerId: 41,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(16);
      fireEvent.pointerMove(agentNode, {
        pointerId: 41,
        clientX: 160,
        clientY: 100,
      });
      env.advanceTime(12);
      fireEvent.pointerMove(agentNode, {
        pointerId: 41,
        clientX: 220,
        clientY: 100,
      });
      const beforeLiveUpdateX = getRectX();
      expect(beforeLiveUpdateX).toBeGreaterThan(initialX);

      // Novo objeto graph (nova invocação de ferramenta) durante o arraste ativo.
      const baseTool = graph1.tools[0];
      if (!baseTool) {
        throw new Error('Fixture precisa de ao menos uma ferramenta');
      }
      const graph2: SessionGraphModel = {
        ...graph1,
        tools: [
          {
            ...baseTool,
            invocationCount: baseTool.invocationCount + 1,
          },
        ],
      };
      rerender(
        <SessionGraphCanvas
          graph={graph2}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );

      env.advanceTime(8);
      fireEvent.pointerUp(agentNode, {
        pointerId: 41,
        clientX: 220,
        clientY: 100,
      });
      env.flushRaf();

      expect(getRectX()).toBeGreaterThan(beforeLiveUpdateX);
    } finally {
      env.restore();
    }
  });

  it('nao gera inercia fantasma em micro-drag de 5px em um unico pointermove (ALTO #2)', () => {
    const env = setupInteractiveMotionEnv(4000);
    try {
      const graph = createGraphFixture();
      render(
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );

      env.mockPointerCapture(screen.getByTestId('graph-active-canvas'));
      const agentNode = screen.getByRole('button', {
        name: 'Agente Coordinator',
      });
      const getRectX = () =>
        Number(
          agentNode.querySelector('rect.graph-actor-rect')?.getAttribute('x'),
        );

      fireEvent.pointerDown(agentNode, {
        button: 0,
        pointerId: 51,
        clientX: 100,
        clientY: 100,
      });
      fireEvent.pointerMove(agentNode, {
        pointerId: 51,
        clientX: 105,
        clientY: 100,
      });
      const releaseX = getRectX();
      fireEvent.pointerUp(agentNode, {
        pointerId: 51,
        clientX: 105,
        clientY: 100,
      });

      env.flushRaf();
      expect(getRectX()).toBe(releaseX);
    } finally {
      env.restore();
    }
  });

  it('interpola zoom exponencial do wheel via rAF ancorado ao cursor e hiberna ao convergir', () => {
    const env = setupInteractiveMotionEnv(5000);
    try {
      const graph = createGraphFixture();
      render(
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );

      const canvas = screen.getByTestId('graph-active-canvas');
      Object.defineProperty(canvas, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          left: 0,
          top: 0,
          width: 800,
          height: 600,
          right: 800,
          bottom: 600,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });

      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -100,
            clientX: 400,
            clientY: 300,
            bubbles: true,
            cancelable: true,
          }),
        );
      });

      // Primeiro frame deve estar em valor intermediário entre 1 e 1.15.
      const firstFrameCount = env.flushRaf(1);
      expect(firstFrameCount).toBe(1);
      const worldGroup = canvas.querySelector('svg > g');
      const midScale = Number(
        /scale\(([\d.]+)\)/.exec(
          worldGroup?.getAttribute('transform') ?? '',
        )?.[1] ?? '0',
      );
      expect(midScale).toBeGreaterThan(1);
      expect(midScale).toBeLessThan(1.15);

      // Ao convergir, para exatamente em translate(-60, -45) scale(1.15) e esvazia fila rAF.
      env.flushRaf(120);
      expect(env.pendingFrames()).toBe(0);
      expect(worldGroup?.getAttribute('transform')).toBe(
        'translate(-60, -45) scale(1.15)',
      );
    } finally {
      env.restore();
    }
  });

  it('bloqueia inercia em pointercancel e quando snapEnabled = true sem Alt', () => {
    const env = setupInteractiveMotionEnv(6000);
    try {
      const graph = createGraphFixture();
      render(
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );

      env.mockPointerCapture(screen.getByTestId('graph-active-canvas'));
      const agentNode = screen.getByRole('button', {
        name: 'Agente Coordinator',
      });
      const snapBtn = screen.getByRole('button', {
        name: 'Alinhar cards à grade',
      });
      const getRectX = () =>
        Number(
          agentNode.querySelector('rect.graph-actor-rect')?.getAttribute('x'),
        );

      // pointercancel bloqueia inércia mesmo após flick rápido.
      fireEvent.pointerDown(agentNode, {
        button: 0,
        pointerId: 61,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(12);
      fireEvent.pointerMove(agentNode, {
        pointerId: 61,
        clientX: 180,
        clientY: 100,
      });
      env.advanceTime(10);
      fireEvent.pointerMove(agentNode, {
        pointerId: 61,
        clientX: 240,
        clientY: 100,
      });
      const cancelX = getRectX();
      env.advanceTime(8);
      fireEvent.pointerCancel(agentNode, {
        pointerId: 61,
        clientX: 240,
        clientY: 100,
      });
      env.flushRaf();
      expect(getRectX()).toBe(cancelX);

      // snapEnabled = true sem Alt também bloqueia inércia.
      fireEvent.click(snapBtn);
      fireEvent.pointerDown(agentNode, {
        button: 0,
        pointerId: 62,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(12);
      fireEvent.pointerMove(agentNode, {
        pointerId: 62,
        clientX: 180,
        clientY: 100,
      });
      env.advanceTime(10);
      fireEvent.pointerMove(agentNode, {
        pointerId: 62,
        clientX: 260,
        clientY: 100,
      });
      const snapReleaseX = getRectX();
      env.advanceTime(8);
      fireEvent.pointerUp(agentNode, {
        pointerId: 62,
        clientX: 260,
        clientY: 100,
      });
      env.flushRaf();
      expect(getRectX()).toBe(snapReleaseX);
    } finally {
      env.restore();
    }
  });

  it('preserva offset de pega no espaco do mundo com zoom = 1.5 e pan nao nulo', () => {
    const graph = createGraphFixture();
    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('graph-active-canvas');
    Object.defineProperty(canvas, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 600,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });
    Object.defineProperty(canvas, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(canvas, 'hasPointerCapture', {
      configurable: true,
      value: vi.fn().mockReturnValue(true),
    });
    Object.defineProperty(canvas, 'releasePointerCapture', {
      configurable: true,
      value: vi.fn(),
    });

    // Aplica zoom 1.5 (via wheel) + pan não nulo (seta direita -> pan.x -= 40).
    const factorTo150 = -Math.log(1.5) / (Math.log(1.15) / 100);
    act(() => {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: factorTo150,
          clientX: 400,
          clientY: 300,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });

    const agentNode = screen.getByRole('button', {
      name: 'Agente Coordinator',
    });
    const getRectX = () =>
      Number(
        agentNode.querySelector('rect.graph-actor-rect')?.getAttribute('x'),
      );
    const startX = getRectX();

    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 71,
      clientX: 200,
      clientY: 150,
    });
    // Deslocamento de 30px na tela em zoom 1.5 = 20px no espaço do mundo.
    fireEvent.pointerMove(agentNode, {
      pointerId: 71,
      clientX: 230,
      clientY: 150,
      altKey: true,
    });
    fireEvent.pointerUp(agentNode, {
      pointerId: 71,
      clientX: 230,
      clientY: 150,
      altKey: true,
    });

    expect(Math.abs(getRectX() - (startX + 20))).toBeLessThanOrEqual(0.2);
  });

  it('evita hover preso em arestas: mantem ordem DOM estavel, reconcilia pointerMove/blur/mouseleave/pointerLeave, exclusividade mutua e wheel zoom', () => {
    const base = createGraphFixture();
    const graph: SessionGraphModel = {
      ...base,
      actors: [
        ...base.actors,
        {
          id: 'sub-isolated',
          kind: 'subagent',
          label: 'Isolated',
          status: 'idle',
          fidelity: 'native',
          isActive: false,
          observedLate: false,
          firstSeenAt: '2026-12-18T10:02:00.000Z',
          lastSeenAt: '2026-12-18T10:02:00.000Z',
          messageSentCount: 0,
          messageReceivedCount: 0,
          toolInvocationCount: 0,
          failedToolCount: 0,
          touchedFileCount: 0,
        },
      ],
      edges: [
        ...base.edges,
        {
          id: 'edge-2',
          fromNodeId: 'sub-1',
          toNodeId: 'agent-1',
          hasOppositePair: true,
          isReturnFlow: true,
          hasDelegation: false,
          messageCount: 1,
          latestAt: '2026-12-18T10:04:00.000Z',
          isActive: false,
          fidelity: 'native',
          previewText: 'Retorno',
          messageIds: [],
        },
      ],
    };
    const { container } = render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('graph-active-canvas');
    const bgRect = canvas.querySelector('svg > rect') as SVGRectElement;
    expect(bgRect).toBeTruthy();
    const edgeButtons = Array.from(
      container.querySelectorAll<SVGGElement>('g.graph-edge'),
    );
    expect(edgeButtons).toHaveLength(2);
    const firstEdge = edgeButtons[0] as SVGGElement;
    const secondEdge = edgeButtons[1] as SVGGElement;
    const initialOrder = edgeButtons.map((el) =>
      el.getAttribute('data-hover-edge'),
    );

    // 1. Hover em aresta NAO reordena <g className="graph-edge"> no DOM.
    fireEvent.pointerEnter(firstEdge);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(true);
    const hoveredOrder = Array.from(
      container.querySelectorAll<SVGGElement>('g.graph-edge'),
    ).map((el) => el.getAttribute('data-hover-edge'));
    expect(hoveredOrder).toEqual(initialOrder);
    expect(
      container
        .querySelector('g.graph-edge-overlays')
        ?.getAttribute('pointer-events'),
    ).toBe('none');

    // 2. Sem pointerLeave na aresta, pointerMove no fundo limpa hover imediatamente.
    fireEvent.pointerMove(bgRect, {
      pointerType: 'mouse',
      buttons: 0,
      clientX: 10,
      clientY: 10,
    });
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(false);
    expect(container.querySelectorAll('.graph-edge-port')).toHaveLength(0);

    // 3. pointerLeave no container do canvas, window blur e document mouseleave limpam hover.
    fireEvent.pointerEnter(firstEdge);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(true);
    fireEvent.pointerLeave(canvas);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(false);

    fireEvent.pointerEnter(firstEdge);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(true);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(false);

    fireEvent.pointerEnter(firstEdge);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(true);
    act(() => {
      document.dispatchEvent(new MouseEvent('mouseleave'));
    });
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(false);

    // 4. Hover mutuamente exclusivo: entrar em ator isolado limpa hover preso na aresta;
    //    entrar na segunda aresta limpa a primeira e destaca apenas a segunda.
    const isolatedActor = screen.getByRole('button', {
      name: 'Subagente Isolated',
    });
    fireEvent.pointerEnter(firstEdge);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(true);
    fireEvent.pointerEnter(isolatedActor);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(false);
    expect(isolatedActor.classList.contains('graph-actor--spotlight')).toBe(
      true,
    );

    fireEvent.pointerEnter(secondEdge);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(false);
    expect(secondEdge.classList.contains('graph-edge--highlighted')).toBe(true);
    expect(isolatedActor.classList.contains('graph-actor--spotlight')).toBe(
      false,
    );
    fireEvent.pointerLeave(secondEdge);
    expect(secondEdge.classList.contains('graph-edge--highlighted')).toBe(
      false,
    );

    // 5. visibilitychange com document.hidden = true limpa hover preso.
    fireEvent.pointerEnter(firstEdge);
    expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(true);
    const origHidden = Object.getOwnPropertyDescriptor(document, 'hidden');
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => true,
    });
    try {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(
        false,
      );
    } finally {
      if (origHidden) {
        Object.defineProperty(document, 'hidden', origHidden);
      } else {
        delete (document as { hidden?: boolean }).hidden;
      }
    }

    // 6. Wheel zoom reconcilia hover apos commit do SVG transform (inclusive em lerp).
    const origElementFromPoint = document.elementFromPoint;
    const env = setupInteractiveMotionEnv(9000);
    let currentHit: Element = firstEdge;
    document.elementFromPoint = vi.fn(() => currentHit);
    Object.defineProperty(canvas, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 600,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });
    try {
      fireEvent.pointerEnter(firstEdge);
      expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(
        true,
      );
      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -100,
            clientX: 400,
            clientY: 300,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      // Frame 1 ainda acerta a aresta -> mantem highlight.
      expect(env.flushRaf(1)).toBe(1);
      expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(
        true,
      );
      // Frame 2 apos lerp move aresta para fora do cursor -> limpa highlight automaticamente.
      currentHit = bgRect;
      expect(env.flushRaf(1)).toBe(1);
      expect(firstEdge.classList.contains('graph-edge--highlighted')).toBe(
        false,
      );
    } finally {
      document.elementFromPoint = origElementFromPoint;
      env.restore();
    }
  });

  it('aplica inercia de pan com decaimento suave, para ao segurar e nao desliza apos pausa longa', () => {
    const env = setupInteractiveMotionEnv(10_000);
    try {
      const graph = createGraphFixture();
      render(
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );
      const canvas = screen.getByTestId('graph-active-canvas');
      const worldGroup = canvas.querySelector('svg > g');
      const readPan = () => {
        const match = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(
          worldGroup?.getAttribute('transform') ?? '',
        );
        return {
          x: Number(match?.[1] ?? '0'),
          y: Number(match?.[2] ?? '0'),
        };
      };

      // 1. Flick rapido -> continua deslizando via rAF e hiberna ao parar.
      fireEvent.pointerDown(canvas, {
        button: 0,
        pointerId: 80,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(16);
      fireEvent.pointerMove(canvas, {
        pointerId: 80,
        clientX: 130,
        clientY: 100,
      });
      env.advanceTime(16);
      fireEvent.pointerMove(canvas, {
        pointerId: 80,
        clientX: 165,
        clientY: 100,
      });
      fireEvent.pointerUp(canvas, {
        pointerId: 80,
        clientX: 165,
        clientY: 100,
      });
      const releasePan = readPan();
      expect(releasePan.x).toBe(65);
      expect(env.pendingFrames()).toBe(1);

      env.flushRaf(2);
      const glidingPan = readPan();
      expect(glidingPan.x).toBeGreaterThan(releasePan.x);

      // Segurar no meio do glide para imediatamente o momentum.
      fireEvent.pointerDown(canvas, {
        button: 0,
        pointerId: 81,
        clientX: 200,
        clientY: 200,
      });
      const caughtPan = readPan();
      env.flushRaf(30);
      expect(readPan().x).toBe(caughtPan.x);
      fireEvent.pointerUp(canvas, {
        pointerId: 81,
        clientX: 200,
        clientY: 200,
      });

      // 1b. Segurar um card no meio do glide tambem interrompe imediatamente o momentum.
      fireEvent.pointerDown(canvas, {
        button: 0,
        pointerId: 84,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(16);
      fireEvent.pointerMove(canvas, {
        pointerId: 84,
        clientX: 145,
        clientY: 100,
      });
      fireEvent.pointerUp(canvas, {
        pointerId: 84,
        clientX: 145,
        clientY: 100,
      });
      env.flushRaf(1);
      const agentNode = screen.getByRole('button', {
        name: 'Agente Coordinator',
      });
      fireEvent.pointerDown(agentNode, {
        button: 0,
        pointerId: 85,
        clientX: 120,
        clientY: 120,
      });
      const caughtByCard = readPan();
      env.flushRaf(30);
      expect(readPan().x).toBe(caughtByCard.x);
      fireEvent.pointerUp(agentNode, {
        pointerId: 85,
        clientX: 120,
        clientY: 120,
      });

      // 2. Segundo flick que hiberna naturalmente.
      fireEvent.pointerDown(canvas, {
        button: 0,
        pointerId: 82,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(16);
      fireEvent.pointerMove(canvas, {
        pointerId: 82,
        clientX: 140,
        clientY: 100,
      });
      fireEvent.pointerUp(canvas, {
        pointerId: 82,
        clientX: 140,
        clientY: 100,
      });
      env.flushRaf(200);
      expect(env.pendingFrames()).toBe(0);

      // 3. Pausa > STALE_THROW_MS (110ms) antes de soltar -> sem inercia fantasma.
      const beforeStale = readPan();
      fireEvent.pointerDown(canvas, {
        button: 0,
        pointerId: 83,
        clientX: 100,
        clientY: 100,
      });
      env.advanceTime(16);
      fireEvent.pointerMove(canvas, {
        pointerId: 83,
        clientX: 150,
        clientY: 100,
      });
      env.advanceTime(180);
      fireEvent.pointerUp(canvas, {
        pointerId: 83,
        clientX: 150,
        clientY: 100,
      });
      expect(env.pendingFrames()).toBe(0);
      expect(readPan().x).toBeCloseTo(beforeStale.x + 50, 1);
    } finally {
      env.restore();
    }
  });

  it('acelera wheel em entalhes rapidos, trava ancora no espaco log e suporta Shift+Wheel/horizontal pan', () => {
    const env = setupInteractiveMotionEnv(12_000);
    try {
      const graph = createGraphFixture();
      render(
        <SessionGraphCanvas
          graph={graph}
          loading={false}
          layout="hierarchy"
          selection={null}
          onSelect={vi.fn()}
          onChangeLayout={vi.fn()}
          onRefresh={vi.fn()}
        />,
      );
      const canvas = screen.getByTestId('graph-active-canvas');
      Object.defineProperty(canvas, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          left: 0,
          top: 0,
          width: 800,
          height: 600,
          right: 800,
          bottom: 600,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });
      const worldGroup = canvas.querySelector('svg > g');
      const parseTransform = () => {
        const tf = worldGroup?.getAttribute('transform') ?? '';
        const t = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(tf);
        const s = /scale\(([\d.]+)\)/.exec(tf);
        return {
          x: Number(t?.[1] ?? '0'),
          y: Number(t?.[2] ?? '0'),
          zoom: Number(s?.[1] ?? '1'),
        };
      };

      const anchorX = 300;
      const anchorY = 200;
      // 1. Entalhe unico exato (1.15x/100px) e trava da ancora partindo de pan/zoom nao nulo.
      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -100,
            clientX: anchorX,
            clientY: anchorY,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      env.flushRaf(120);
      const singleNotch = parseTransform();
      expect(singleNotch.zoom).toBeCloseTo(1.15, 3);

      // Reset streak (avanca > 180ms), aplica micro-scroll linear (< 40px) e verifica ancora nao nula.
      env.advanceTime(300);
      const worldBeforeMicro = {
        wx: (anchorX - singleNotch.x) / singleNotch.zoom,
        wy: (anchorY - singleNotch.y) / singleNotch.zoom,
      };
      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -20,
            clientX: anchorX,
            clientY: anchorY,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      env.flushRaf(1);
      const midMicro = parseTransform();
      expect((anchorX - midMicro.x) / midMicro.zoom).toBeCloseTo(
        worldBeforeMicro.wx,
        0,
      );
      expect((anchorY - midMicro.y) / midMicro.zoom).toBeCloseTo(
        worldBeforeMicro.wy,
        0,
      );
      env.flushRaf(120);
      const afterMicro = parseTransform();

      // Dois entalhes rapidos consecutivos (dentro de 180ms) devem ir alem de afterMicro.zoom * 1.15^2.
      env.advanceTime(300);
      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -100,
            clientX: anchorX,
            clientY: anchorY,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      env.advanceTime(40);
      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -100,
            clientX: anchorX,
            clientY: anchorY,
            bubbles: true,
            cancelable: true,
          }),
        );
      });

      // No frame intermediario, ponto do mundo sob (anchorX, anchorY) permanece travado.
      env.flushRaf(1);
      const mid = parseTransform();
      expect((anchorX - mid.x) / mid.zoom).toBeCloseTo(worldBeforeMicro.wx, 0);
      expect((anchorY - mid.y) / mid.zoom).toBeCloseTo(worldBeforeMicro.wy, 0);

      env.flushRaf(120);
      const zoomed = parseTransform();
      expect(zoomed.zoom).toBeGreaterThan(afterMicro.zoom * 1.15 * 1.15);

      // Shift+Wheel faz pan horizontal sem alterar zoom.
      const beforeShift = parseTransform();
      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: 80,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      env.flushRaf(120);
      const afterShift = parseTransform();
      expect(afterShift.zoom).toBeCloseTo(beforeShift.zoom, 3);
      expect(afterShift.x).toBeCloseTo(beforeShift.x - 80, 1);

      // Scroll horizontal puro faz pan X sem alterar zoom.
      const beforeHoriz = parseTransform();
      act(() => {
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaX: 50,
            deltaY: 0,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      env.flushRaf(120);
      const afterHoriz = parseTransform();
      expect(afterHoriz.zoom).toBeCloseTo(beforeHoriz.zoom, 3);
      expect(afterHoriz.x).toBeCloseTo(beforeHoriz.x - 50, 1);
    } finally {
      env.restore();
    }
  });

  it('permite pan com botao do meio e Espaco sobre cards, limpa Espaco no blur e faz fit no duplo clique', () => {
    const graph = createGraphFixture();
    const onSelectMock = vi.fn();
    render(
      <SessionGraphCanvas
        graph={graph}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={onSelectMock}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    const canvas = screen.getByTestId('graph-active-canvas');
    const agentNode = screen.getByRole('button', {
      name: 'Agente Coordinator',
    });
    const worldGroup = canvas.querySelector('svg > g');
    const readPanX = () =>
      Number(
        /translate\(([-\d.]+),/.exec(
          worldGroup?.getAttribute('transform') ?? '',
        )?.[1] ?? '0',
      );
    const readAgentX = () =>
      Number(agentNode.querySelector('rect')?.getAttribute('x'));
    const initialAgentX = readAgentX();

    // Botao do meio sobre card faz pan REAL (pointerType: 'mouse', buttons: 4) sem mover o card nem limpar selecao.
    fireEvent.pointerDown(agentNode, {
      button: 1,
      pointerId: 90,
      pointerType: 'mouse',
      buttons: 4,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(canvas, {
      pointerId: 90,
      pointerType: 'mouse',
      buttons: 4,
      clientX: 160,
      clientY: 100,
    });
    fireEvent.pointerUp(canvas, {
      pointerId: 90,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 160,
      clientY: 100,
    });
    expect(readPanX()).toBe(60);
    expect(readAgentX()).toBe(initialAgentX);
    expect(onSelectMock).not.toHaveBeenCalled();

    // Clique simples do botao do meio no fundo nao limpa selecao.
    fireEvent.pointerDown(canvas, {
      button: 1,
      pointerId: 92,
      pointerType: 'mouse',
      buttons: 4,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerUp(canvas, {
      pointerId: 92,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 10,
      clientY: 10,
    });
    expect(onSelectMock).not.toHaveBeenCalled();

    // Foco em <g role="button"> ou Ctrl+Space NAO ativa modo space-pan.
    agentNode.focus();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    });
    expect(canvas.classList.contains('graph-canvas--space-pan')).toBe(false);
    canvas.focus();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { code: 'Space', ctrlKey: true }),
      );
    });
    expect(canvas.classList.contains('graph-canvas--space-pan')).toBe(false);

    // Espaco + arraste esquerdo (buttons: 1) sobre card faz pan sem mover o card.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    });
    expect(canvas.classList.contains('graph-canvas--space-pan')).toBe(true);
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 91,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(canvas, {
      pointerId: 91,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 140,
      clientY: 100,
    });
    fireEvent.pointerUp(canvas, {
      pointerId: 91,
      pointerType: 'mouse',
      buttons: 0,
      clientX: 140,
      clientY: 100,
    });
    expect(readPanX()).toBe(100);
    expect(readAgentX()).toBe(initialAgentX);

    // Blur limpa modo Espaco.
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(canvas.classList.contains('graph-canvas--space-pan')).toBe(false);

    // Duplo clique no fundo chama fitToView (reseta pan deslocado).
    fireEvent.doubleClick(canvas);
    expect(readPanX()).not.toBe(100);
  });
});

describe('GraphInspectorPanel', () => {
  it('separa mensagens recebidas e enviadas em abas próprias, abrindo em Recebidas', () => {
    const base = createGraphFixture();
    const firstMsg = base.messages[0] as SessionGraphModel['messages'][number];
    const graph: SessionGraphModel = {
      ...base,
      messages: [
        {
          ...firstMsg,
          id: 'msg-in',
          eventId: 'ev-msg-in',
          fromNodeId: 'sub-1',
          toNodeId: 'agent-1',
          direction: 'inbound',
          kind: 'message',
          content: 'Revisão concluída sem achados.',
        },
        firstMsg,
      ],
    };

    render(
      <GraphInspectorPanel
        graph={graph}
        selection={{ kind: 'actor', id: 'agent-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );

    expect(screen.queryByRole('tab', { name: /Mensagens/ })).toBeNull();
    const receivedTab = screen.getByRole('tab', { name: 'Recebidas (1)' });
    const sentTab = screen.getByRole('tab', { name: 'Enviadas (1)' });
    expect(receivedTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Revisão concluída sem achados.')).toBeTruthy();
    expect(
      screen.queryByText('Validar cobertura dos testes de UI.'),
    ).toBeNull();
    expect(screen.getByText('De')).toBeTruthy();

    fireEvent.click(sentTab);
    expect(sentTab.getAttribute('aria-selected')).toBe('true');
    expect(
      screen.getByText('Validar cobertura dos testes de UI.'),
    ).toBeTruthy();
    expect(screen.queryByText('Revisão concluída sem achados.')).toBeNull();
    expect(screen.getByText('Para')).toBeTruthy();
  });

  it('identifica no nó do usuário quem escreveu cada mensagem, abrindo nas do usuário', () => {
    const base = createGraphFixture();
    const agent = base.actors.find(
      (a) => a.id === 'agent-1',
    ) as SessionGraphModel['actors'][number];
    const msg = base.messages[0] as SessionGraphModel['messages'][number];
    render(
      <GraphInspectorPanel
        graph={{
          ...base,
          actors: [
            ...base.actors.filter((a) => a.id !== 'user'),
            { ...agent, id: 'user', kind: 'user', label: 'Usuário' },
          ],
          messages: [
            {
              ...msg,
              id: 'm-user',
              fromNodeId: 'user',
              toNodeId: 'agent-1',
              content: 'Corrija o login.',
            },
            {
              ...msg,
              id: 'm-agent',
              fromNodeId: 'agent-1',
              toNodeId: 'user',
              content: 'Login corrigido.',
            },
          ],
        }}
        selection={{ kind: 'actor', id: 'user' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole('tab', { name: /Enviadas|Recebidas/ }),
    ).toBeNull();
    const userTab = screen.getByRole('tab', { name: 'Do usuário (1)' });
    expect(userTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Corrija o login.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Do agente (1)' }));
    expect(screen.getByText('Login corrigido.')).toBeTruthy();
  });

  it('supports APG tab keyboard navigation and closes on Escape with stopPropagation/preventDefault', () => {
    const graph = createGraphFixture();
    const onClose = vi.fn();

    render(
      <GraphInspectorPanel
        graph={graph}
        selection={{ kind: 'actor', id: 'agent-1' }}
        onClose={onClose}
        onOpenFileDiff={vi.fn()}
      />,
    );

    // Coordinator só enviou mensagens: aba Recebidas (0) fica oculta.
    const messagesTab = screen.getByRole('tab', { name: 'Enviadas (1)' });
    expect(screen.queryByRole('tab', { name: /Recebidas/ })).toBeNull();
    const toolsTab = screen.getByRole('tab', { name: 'Ferramentas (2)' });
    const filesTab = screen.getByRole('tab', { name: 'Arquivos (1)' });
    // Histórico foi removido do inspetor (continua no módulo Histórico e métricas).
    expect(screen.queryByRole('tab', { name: /Histórico/ })).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(3);

    expect(messagesTab.getAttribute('aria-selected')).toBe('true');
    expect(
      screen.getByText('Validar cobertura dos testes de UI.'),
    ).toBeTruthy();

    messagesTab.focus();
    fireEvent.keyDown(messagesTab, { key: 'ArrowRight' });
    expect(toolsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(toolsTab);
    expect(screen.getByText('run_tests')).toBeTruthy();

    fireEvent.keyDown(toolsTab, { key: 'ArrowRight' });
    expect(filesTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(filesTab);
    expect(screen.getByText('src/index.ts')).toBeTruthy();

    fireEvent.keyDown(filesTab, { key: 'ArrowRight' });
    expect(messagesTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(messagesTab);

    fireEvent.keyDown(messagesTab, { key: 'End' });
    expect(filesTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(filesTab);

    fireEvent.keyDown(filesTab, { key: 'ArrowLeft' });
    expect(toolsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(toolsTab);

    fireEvent.keyDown(toolsTab, { key: 'Home' });
    expect(messagesTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(messagesTab);

    const escapeEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    const stopPropagationSpy = vi.spyOn(escapeEvent, 'stopPropagation');

    act(() => {
      window.dispatchEvent(escapeEvent);
    });

    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(stopPropagationSpy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('agrupa ferramentas recolhidas sem chips duplicados, expande cada chamada com um único controle e limpa tags <USER_REQUEST>', () => {
    const base = createGraphFixture();
    const firstMsg = base.messages[0];
    if (!firstMsg) {
      throw new Error('Fixture sem mensagem base');
    }
    const onOpenFileDiff = vi.fn();
    const graph: SessionGraphModel = {
      ...base,
      messages: [
        {
          ...firstMsg,
          content:
            '<USER_REQUEST>\nLimpar resposta do agente\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nhora local\n</ADDITIONAL_METADATA>',
        },
      ],
      tools: [
        {
          ...(base.tools[0] as SessionGraphModel['tools'][number]),
          invocations: [
            {
              ...(base.tools[0]
                ?.invocations[0] as SessionGraphModel['tools'][number]['invocations'][number]),
              outputSummary: 'Tests 26 passed',
            },
          ],
        },
        {
          id: 'tool-2',
          agentId: 'agent-1',
          toolName: 'read_file',
          invocationCount: 3,
          runningCount: 0,
          succeededCount: 3,
          failedCount: 0,
          latestStatus: 'succeeded',
          lastInvokedAt: '2026-12-18T10:00:08.000Z',
          fidelity: 'native',
          invocations: [],
        },
      ],
    };

    render(
      <GraphInspectorPanel
        graph={graph}
        selection={{ kind: 'actor', id: 'agent-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={onOpenFileDiff}
      />,
    );

    // Mensagem limpa sem <USER_REQUEST> nem <ADDITIONAL_METADATA>.
    expect(screen.getByText('Limpar resposta do agente')).toBeTruthy();
    expect(screen.queryByText(/USER_REQUEST/)).toBeNull();
    expect(screen.queryByText(/ADDITIONAL_METADATA/)).toBeNull();

    // Sem faixa de chips duplicada nem filtro "Mostrar todos".
    expect(screen.queryByLabelText('Comandos usados pelo agente')).toBeNull();
    expect(screen.queryByRole('button', { name: 'read_file ×3' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Ferramentas (2)' }));
    expect(screen.queryByRole('button', { name: 'Mostrar todos' })).toBeNull();

    // Grupos começam recolhidos quando há mais de um tipo de ferramenta.
    const runTestsGroup = screen.getByRole('button', { name: /run_tests/ });
    expect(runTestsGroup.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('npm run test')).toBeNull();

    // Grupo sem chamadas detalhadas não é clicável, mas mantém o resumo.
    expect(screen.queryByRole('button', { name: /read_file/ })).toBeNull();
    expect(screen.getByText('read_file')).toBeTruthy();
    expect(screen.getByText(/concluída · ×3/)).toBeTruthy();

    // Abrir grupo -> uma linha por chamada (sem Expandir/Ver entrada/Ver saída separados).
    fireEvent.click(runTestsGroup);
    expect(runTestsGroup.getAttribute('aria-expanded')).toBe('true');
    const invocationRow = screen.getByRole('button', { name: /npm run test/ });
    expect(invocationRow.getAttribute('aria-expanded')).toBe('false');
    expect(
      screen.queryByRole('button', { name: 'Expandir comando' }),
    ).toBeNull();
    expect(screen.queryByText('Ver saída')).toBeNull();
    expect(screen.queryByText('Tests 26 passed')).toBeNull();

    fireEvent.click(invocationRow);
    expect(invocationRow.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Saída')).toBeTruthy();
    expect(screen.getByText('Tests 26 passed')).toBeTruthy();
    expect(screen.getByText(/exit 0/)).toBeTruthy();

    fireEvent.click(runTestsGroup);
    expect(screen.queryByText('Tests 26 passed')).toBeNull();

    // Linha do arquivo abre o diff diretamente.
    fireEvent.click(screen.getByRole('tab', { name: 'Arquivos (1)' }));
    expect(screen.queryByRole('button', { name: 'Ver diff' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: /^Abrir diff de src\/index\.ts \(modified · /,
      }),
    );
    expect(onOpenFileDiff).toHaveBeenCalledWith('src/index.ts');
  });

  it('preserva tipo e horário de arquivo externo, mostra aviso do filesystem sem arquivos do harness e horários de chamada sem detalhes', () => {
    const base = createGraphFixture();
    const baseFile = base
      .fileChanges[0] as SessionGraphModel['fileChanges'][number];
    const baseTool = base.tools[0] as SessionGraphModel['tools'][number];
    const baseInv = baseTool
      .invocations[0] as SessionGraphModel['tools'][number]['invocations'][number];
    const graph: SessionGraphModel = {
      ...base,
      messages: [],
      tools: [
        {
          ...baseTool,
          invocations: [
            {
              ...baseInv,
              commandLine: undefined,
              inputSummary: undefined,
              outputSummary: undefined,
            },
          ],
        },
      ],
      fileChanges: [
        {
          ...baseFile,
          id: 'fc-ext',
          relativePath: '../outside/config.json',
          isExternalPath: true,
          change: 'created',
        },
        {
          ...baseFile,
          id: 'fc-fs',
          source: 'filesystem',
          agentId: undefined,
        },
      ],
    };

    const { rerender } = render(
      <GraphInspectorPanel
        graph={graph}
        selection={{ kind: 'actor', id: 'agent-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );

    // Aviso do filesystem visível já na aba inicial.
    expect(screen.getByRole('note').textContent).toBe(
      '1 evento(s) em Arquivos e Diffs.',
    );

    // Chamada sem comando/entrada/saída: linha estática com início → fim.
    expect(screen.getByText('10:02:00.000 → 10:03:00.000')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /10:02:00\.000/ })).toBeNull();

    // Arquivo externo: não clicável, mas mantém tipo e horário.
    fireEvent.click(screen.getByRole('tab', { name: 'Arquivos (1)' }));
    expect(screen.queryByRole('button', { name: /Abrir diff/ })).toBeNull();
    expect(
      screen.getByText('created · 10:02:30.000 · fora do projeto'),
    ).toBeTruthy();

    // Grafo ao vivo: aba ativa some -> cai para Ferramentas e não pula de volta.
    const filesTab = screen.getByRole('tab', { name: 'Arquivos (1)' });
    filesTab.focus();
    const withoutHarnessFiles: SessionGraphModel = {
      ...graph,
      fileChanges: graph.fileChanges.filter((f) => f.source === 'filesystem'),
    };
    rerender(
      <GraphInspectorPanel
        graph={withoutHarnessFiles}
        selection={{ kind: 'actor', id: 'agent-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText('10:02:00.000 → 10:03:00.000')).toBeTruthy();
    // Foco devolvido ao inspetor em vez de cair no body.
    expect(document.activeElement?.classList.contains('inspector-body')).toBe(
      true,
    );

    rerender(
      <GraphInspectorPanel
        graph={graph}
        selection={{ kind: 'actor', id: 'agent-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );
    expect(
      screen
        .getByRole('tab', { name: 'Ferramentas (2)' })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('oculta abas vazias, abre em Ferramentas quando há falhas e expande o grupo do nó de ferramenta selecionado', () => {
    const base = createGraphFixture();
    const baseTool = base.tools[0] as SessionGraphModel['tools'][number];
    const failingGraph: SessionGraphModel = {
      ...base,
      fileChanges: [],
      tools: [{ ...baseTool, failedCount: 1, latestStatus: 'failed' }],
    };

    const { unmount } = render(
      <GraphInspectorPanel
        graph={failingGraph}
        selection={{ kind: 'actor', id: 'agent-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );

    // Arquivos (0) não aparece; falhas abrem direto em Ferramentas.
    expect(screen.queryByRole('tab', { name: /Arquivos/ })).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(
      screen
        .getByRole('tab', { name: 'Ferramentas (2)' })
        .getAttribute('aria-selected'),
    ).toBe('true');
    // Grupo único já vem aberto e exibe a contagem de erros.
    expect(
      screen
        .getByRole('button', { name: /run_tests/ })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByText(/1 erro\(s\)/)).toBeTruthy();
    unmount();

    // Seleção de nó de ferramenta: só Ferramentas -> sem tablist, grupo aberto.
    const toolOnlyGraph: SessionGraphModel = {
      ...base,
      messages: [],
      fileChanges: [],
    };
    render(
      <GraphInspectorPanel
        graph={toolOnlyGraph}
        selection={{ kind: 'tool', id: 'tool-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(
      screen
        .getByRole('button', { name: /run_tests/ })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: /npm run test/ })).toBeTruthy();
  });

  it('mostra estado vazio quando o agente não tem atividade', () => {
    const base = createGraphFixture();
    render(
      <GraphInspectorPanel
        graph={base}
        selection={{ kind: 'actor', id: 'sub-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );
    // Reviewer recebeu a delegação: só Mensagens -> lista direta, sem abas.
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(
      screen.getByText('Validar cobertura dos testes de UI.'),
    ).toBeTruthy();
    cleanup();

    render(
      <GraphInspectorPanel
        graph={{ ...base, messages: [] }}
        selection={{ kind: 'actor', id: 'sub-1' }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );
    expect(screen.getByText('Sem atividade.')).toBeTruthy();
  });

  it('limpa tags <USER_REQUEST> e <ADDITIONAL_METADATA> tambem no inspetor de conexao direcional', () => {
    const base = createGraphFixture();
    const firstMsg = base.messages[0];
    if (!firstMsg) {
      throw new Error('Fixture sem mensagem base');
    }
    const graph: SessionGraphModel = {
      ...base,
      messages: [
        {
          ...firstMsg,
          content:
            '<USER_REQUEST>\nDelegação limpa na aresta\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nmeta\n</ADDITIONAL_METADATA>',
        },
      ],
    };

    render(
      <GraphInspectorPanel
        graph={graph}
        selection={{
          kind: 'edge',
          id: 'edge-1',
          fromNodeId: 'agent-1',
          toNodeId: 'sub-1',
        }}
        onClose={vi.fn()}
        onOpenFileDiff={vi.fn()}
      />,
    );

    expect(screen.getByText('Delegação limpa na aresta')).toBeTruthy();
    expect(screen.queryByText(/USER_REQUEST/)).toBeNull();
  });
});

describe('ProjectFilesPanel', () => {
  it('renders clean empty state without project', () => {
    render(<ProjectFilesPanel project={null} fileChanges={[]} />);

    expect(
      screen.getByText(
        'Selecione um projeto para inspecionar arquivos e diffs.',
      ),
    ).toBeTruthy();
  });

  it('loads project tree, triggers getProjectFileDiff on file selection, and renders unified diff', async () => {
    const project = createProjectFixture();
    const tree: ProjectFileTree = {
      projectId: 'proj-1',
      rootPath: '/repo',
      totalFiles: 1,
      totalDirectories: 1,
      truncated: false,
      entries: [
        {
          name: 'src',
          relativePath: 'src',
          kind: 'directory',
          children: [
            {
              name: 'index.ts',
              relativePath: 'src/index.ts',
              kind: 'file',
              sizeBytes: 128,
            },
          ],
        },
      ],
    };
    const diff: ProjectFileDiff = {
      relativePath: 'src/index.ts',
      status: 'available',
      baseLabel: 'HEAD',
      targetLabel: 'Working Tree',
      addedLines: 1,
      removedLines: 1,
      hunks: [
        {
          header: '@@ -1,2 +1,2 @@',
          oldStart: 1,
          oldLines: 2,
          newStart: 1,
          newLines: 2,
          lines: [
            {
              kind: 'remove',
              oldLineNumber: 1,
              content: 'export const version = 1;',
            },
            {
              kind: 'add',
              newLineNumber: 1,
              content: 'export const version = 2;',
            },
            {
              kind: 'context',
              oldLineNumber: 2,
              newLineNumber: 2,
              content: 'export const ready = true;',
            },
          ],
        },
      ],
    };

    const listProjectFiles = vi
      .fn()
      .mockResolvedValue({ ok: true, data: tree });
    const getProjectFileDiff = vi
      .fn()
      .mockResolvedValue({ ok: true, data: diff });

    (window as { agentControl?: unknown }).agentControl = {
      listProjectFiles,
      getProjectFileDiff,
    };

    render(<ProjectFilesPanel project={project} fileChanges={[]} />);

    expect(
      screen.getByText(
        'Selecione um arquivo para ver o diff em relação ao HEAD.',
      ),
    ).toBeTruthy();

    await waitFor(() => {
      expect(listProjectFiles).toHaveBeenCalledWith({ projectId: 'proj-1' });
    });

    const fileBtn = await screen.findByRole('button', { name: 'index.ts' });
    fireEvent.click(fileBtn);

    await waitFor(() => {
      expect(getProjectFileDiff).toHaveBeenCalledWith({
        projectId: 'proj-1',
        relativePath: 'src/index.ts',
      });
    });

    expect(await screen.findByText('@@ -1,2 +1,2 @@')).toBeTruthy();
    expect(screen.getByText('export const version = 1;')).toBeTruthy();
    expect(screen.getByText('export const version = 2;')).toBeTruthy();
    expect(screen.getByText('HEAD → Working Tree · +1 −1')).toBeTruthy();
  });

  it('oculta chrome morto no estado vazio do grafo e remove ruido visual de bytes/cabecalhos redundantes em Arquivos', async () => {
    const { rerender, unmount } = render(
      <SessionGraphCanvas
        graph={null}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
        onOpenIntegration={vi.fn()}
      />,
    );

    // Estado vazio sem loading não renderiza barra de 13 controles inativos nem overlays flutuantes e estiliza CTA primário.
    expect(document.querySelector('.graph-toolbar')).toBeNull();
    expect(document.querySelector('.graph-canvas-hint')).toBeNull();
    expect(document.querySelector('.graph-pan-controls')).toBeNull();
    const openIntBtn = screen.getByRole('button', { name: 'Abrir integração' });
    expect(openIntBtn.classList.contains('rail-action-btn--primary')).toBe(
      true,
    );
    expect(openIntBtn.classList.contains('rail-primary-btn')).toBe(false);

    // Em loading, toolbar aparece com Atualizar desabilitado.
    rerender(
      <SessionGraphCanvas
        graph={null}
        loading={true}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    expect(document.querySelector('.graph-toolbar')).not.toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Atualizar' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    // Em grafo ativo, controles de grade/reorganizar/ajustar são icon-only e cards não têm grip/divider decorativos.
    rerender(
      <SessionGraphCanvas
        graph={createGraphFixture()}
        loading={false}
        layout="hierarchy"
        selection={null}
        onSelect={vi.fn()}
        onChangeLayout={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );
    expect(document.querySelector('.graph-canvas-hint')).toBeNull();
    expect(document.querySelector('.graph-pan-controls')).toBeNull();
    expect(document.querySelector('.graph-actor-grip')).toBeNull();
    expect(document.querySelector('.graph-actor-divider')).toBeNull();
    expect(
      document.querySelector('path.graph-actor-band')?.getAttribute('d'),
    ).toContain('V 89 H');
    expect(
      screen.getByRole('button', { name: 'Alinhar cards à grade' }).textContent,
    ).toBe('');
    expect(
      screen.getByRole('button', { name: 'Reorganizar cards' }).textContent,
    ).toBe('');
    expect(
      screen.getByRole('button', { name: 'Ajustar grafo à tela' }).textContent,
    ).toBe('');
    unmount();

    // ProjectFilesPanel: sem cabeçalho genérico antes de selecionar arquivo, sem bytes na árvore e badge curto.
    const project = createProjectFixture();
    const tree: ProjectFileTree = {
      projectId: 'proj-1',
      rootPath: '/repo',
      totalFiles: 1,
      totalDirectories: 0,
      truncated: false,
      entries: [
        {
          name: 'index.ts',
          relativePath: 'src/index.ts',
          kind: 'file',
          sizeBytes: 128,
        },
      ],
    };
    (window as { agentControl?: unknown }).agentControl = {
      listProjectFiles: vi.fn().mockResolvedValue({ ok: true, data: tree }),
      getProjectFileDiff: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          relativePath: 'src/index.ts',
          status: 'unchanged',
          message: 'Sem alterações.',
          addedLines: 0,
          removedLines: 0,
          hunks: [],
        },
      }),
    };

    const filesRender = render(
      <ProjectFilesPanel
        project={project}
        fileChanges={[
          {
            id: 'fc-1',
            eventId: 'ev-1',
            path: '/repo/src/index.ts',
            relativePath: 'src/index.ts',
            isExternalPath: false,
            change: 'modified',
            source: 'harness',
            occurredAt: '2026-12-18T10:00:00.000Z',
            fidelity: 'native',
          },
        ]}
      />,
    );

    expect(document.querySelector('.diff-header')).toBeNull();
    const treeFileBtn = await screen.findByRole('button', {
      name: 'index.ts (Modificado)',
    });
    expect(screen.queryByText('128 B')).toBeNull();
    expect(screen.queryByText('M · Modificado')).toBeNull();
    fireEvent.click(treeFileBtn);
    expect(await screen.findByText('Sem alterações pendentes')).toBeTruthy();
    expect(screen.queryByText('Sem alterações.')).toBeNull();

    // Clicar em Atualizar recarrega arvore e tambem o diff do arquivo selecionado.
    const bridge = (
      window as {
        agentControl?: {
          listProjectFiles: ReturnType<typeof vi.fn>;
          getProjectFileDiff: ReturnType<typeof vi.fn>;
        };
      }
    ).agentControl;
    expect(bridge?.getProjectFileDiff).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => {
      expect(bridge?.listProjectFiles).toHaveBeenCalledTimes(2);
      expect(bridge?.getProjectFileDiff).toHaveBeenCalledTimes(2);
    });
    filesRender.unmount();

    // ProjectsRail: oculta campo de busca para <= 3 sessões e exibe a partir de 4 sessões.
    const makeSess = (idx: number): SessionRecord => ({
      id: `s-${idx}`,
      projectId: 'proj-1',
      harness: 'antigravity',
      title: `Sessão ${idx}`,
      status: 'completed',
      observedLate: false,
      firstEventAt: '2026-12-18T10:00:00.000Z',
      lastEventAt: '2026-12-18T10:01:00.000Z',
      eventCount: idx,
      createdAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T10:01:00.000Z',
    });
    const railRender = render(
      <ProjectsRail
        open={true}
        projects={[project]}
        selectedProjectId="proj-1"
        sessions={[makeSess(1), makeSess(2)]}
        selectedSessionId="s-1"
        errorMessage={null}
        onSelectProject={vi.fn()}
        onSelectSession={vi.fn()}
        onPickProject={vi.fn()}
        onRegisterProjectPath={vi.fn().mockResolvedValue(true)}
      />,
    );
    expect(
      screen.queryByLabelText('Filtrar histórico lateral de sessões'),
    ).toBeNull();

    railRender.rerender(
      <ProjectsRail
        open={true}
        projects={[project]}
        selectedProjectId="proj-1"
        sessions={[makeSess(1), makeSess(2), makeSess(3), makeSess(4)]}
        selectedSessionId="s-1"
        errorMessage={null}
        onSelectProject={vi.fn()}
        onSelectSession={vi.fn()}
        onPickProject={vi.fn()}
        onRegisterProjectPath={vi.fn().mockResolvedValue(true)}
      />,
    );
    const filterInput = screen.getByLabelText(
      'Filtrar histórico lateral de sessões',
    );
    fireEvent.change(filterInput, { target: { value: 'Sessão 3' } });
    const session3Btn = screen.getByRole('button', { name: /Sessão 3/ });
    expect(session3Btn.getAttribute('title')).toBe('Sessão 3');
    expect(screen.queryByRole('button', { name: /Sessão 1/ })).toBeNull();
    fireEvent.change(filterInput, { target: { value: 'inexistente' } });
    expect(screen.getByText('Nenhum resultado.')).toBeTruthy();
  });
});

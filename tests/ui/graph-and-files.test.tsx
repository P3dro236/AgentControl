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
import { afterEach, describe, expect, it, vi } from 'vitest';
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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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

  it('renders actors, tools and edges and dispatches onSelect on click', () => {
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
    const toolNode = screen.getByRole('button', {
      name: 'Ferramenta run_tests, 2 invocações',
    });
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

    fireEvent.click(toolNode);
    expect(onSelect).toHaveBeenNthCalledWith(3, {
      kind: 'tool',
      id: 'tool-1',
    });

    fireEvent.click(edgeNode);
    expect(onSelect).toHaveBeenNthCalledWith(4, {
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
});

describe('GraphInspectorPanel', () => {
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

    const messagesTab = screen.getByRole('tab', { name: 'Mensagens (1)' });
    const toolsTab = screen.getByRole('tab', { name: 'Ferramentas (2)' });
    const filesTab = screen.getByRole('tab', { name: 'Arquivos (1)' });
    const historyTab = screen.getByRole('tab', { name: 'Histórico (1)' });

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

    fireEvent.keyDown(filesTab, { key: 'End' });
    expect(historyTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(historyTab);
    expect(screen.getByText('Delegação enviada para Reviewer')).toBeTruthy();

    fireEvent.keyDown(historyTab, { key: 'ArrowLeft' });
    expect(filesTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(filesTab);

    fireEvent.keyDown(filesTab, { key: 'Home' });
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
    fireEvent.change(filterInput, { target: { value: 'inexistente' } });
    expect(screen.getByText('Nenhum resultado.')).toBeTruthy();
  });
});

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
import type {
  ProjectFileDiff,
  ProjectFileTree,
  ProjectRecord,
  SessionGraphModel,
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

    fireEvent.click(screen.getByRole('button', { name: 'Raias' }));
    expect(onChangeLayout).toHaveBeenCalledWith('swimlanes');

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
    const resetBtn = screen.getByRole('button', { name: 'Reorganizar cards' });
    const getRectX = () =>
      Number(
        agentNode.querySelector('rect.graph-actor-rect')?.getAttribute('x'),
      );

    const initialX = getRectX();
    expect((resetBtn as HTMLButtonElement).disabled).toBe(true);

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

    // Arraste real com snap de 16px: captura apenas ao ultrapassar o limiar.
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
      clientY: 147,
    });
    expect(setCaptureSpy).toHaveBeenCalledWith(1);
    fireEvent.pointerUp(agentNode, {
      pointerId: 1,
      clientX: 123,
      clientY: 147,
    });
    fireEvent.click(agentNode);

    const snappedX = getRectX();
    expect(snappedX % 16).toBe(0);
    expect(snappedX).not.toBe(initialX);
    expect(onSelect).not.toHaveBeenCalled();
    expect(releaseCaptureSpy).toHaveBeenCalledWith(1);
    expect((resetBtn as HTMLButtonElement).disabled).toBe(false);
    expect(
      window.localStorage.getItem('agent-control:graph-positions:v1'),
    ).toBeTruthy();

    // Arraste com Alt ignora o snap.
    fireEvent.pointerDown(agentNode, {
      button: 0,
      pointerId: 2,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(agentNode, {
      pointerId: 2,
      clientX: 107,
      clientY: 103,
      altKey: true,
    });
    fireEvent.pointerUp(agentNode, {
      pointerId: 2,
      clientX: 107,
      clientY: 103,
      altKey: true,
    });
    expect(getRectX()).toBe(snappedX + 7);

    // Reorganizar restaura coordenada original.
    fireEvent.click(resetBtn);
    expect(getRectX()).toBe(initialX);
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

    // Toggle da grade de snap.
    expect(snapBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(snapBtn);
    expect(snapBtn.getAttribute('aria-pressed')).toBe('false');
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
});

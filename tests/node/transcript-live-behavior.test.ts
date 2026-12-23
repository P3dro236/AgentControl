import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdCompressSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { createClaudeCodeAdapter } from '../../src/adapters/harness/claude-code';
import { createCodexAdapter } from '../../src/adapters/harness/codex';
import { GetSessionGraphUseCase } from '../../src/core/use-cases/get-session-graph';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import { ListSessionsUseCase } from '../../src/core/use-cases/query-events';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const PARENT = '11111111-1111-4111-8111-111111111111';
const CHILD = 'a1b2c3d4e5f60718';
const THREAD = '33333333-3333-4333-8333-333333333333';
const START_MS = Date.parse('2026-12-22T01:00:00.000Z');

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

type Row = Record<string, unknown>;

function setup(harness: 'claude-code' | 'codex', syncTimeBudgetMs?: number) {
  const sandbox = mkdtempSync(join(tmpdir(), 'ac-live-'));
  cleanups.push(() => rmSync(sandbox, { recursive: true, force: true }));
  const projectRoot = join(sandbox, 'app');
  const home = join(sandbox, 'home');
  const transcriptDir =
    harness === 'claude-code'
      ? join(home, 'projects', projectRoot.replace(/[^a-zA-Z0-9]/g, '-'))
      : join(home, 'sessions', '2026', '12', '22');
  mkdirSync(projectRoot);
  mkdirSync(transcriptDir, { recursive: true });
  const persistence = new SqlitePersistence(join(sandbox, 'test.sqlite'));
  persistence.migrate(ALL_MIGRATIONS);
  cleanups.push(() => persistence.close());
  const register = (name: string, rootPath: string) =>
    new RegisterProjectUseCase(persistence.projects, sha256Hex).execute({
      name,
      rootPath,
    }).project;
  const project = register('app', projectRoot);
  let nowMs = START_MS + 60_000;
  const options = {
    persistence,
    ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
    now: () => new Date(nowMs),
    ...(syncTimeBudgetMs !== undefined ? { syncTimeBudgetMs } : {}),
  };
  const adapter =
    harness === 'claude-code'
      ? createClaudeCodeAdapter({ ...options, configDir: home })
      : createCodexAdapter({ ...options, codexHome: home });
  const enable = (target = project) =>
    adapter.applyConfiguration({
      project: target,
      detailProfile: 'detailed',
      enableDiagnosticRule: false,
      authorized: true,
    });
  enable();

  let second = 0;
  const stamp = () => {
    second += 1;
    return new Date(START_MS + second * 1000).toISOString();
  };
  const append = (path: string, rows: readonly Row[]) =>
    appendFileSync(
      path,
      rows
        .map((row) => `${JSON.stringify({ timestamp: stamp(), ...row })}\n`)
        .join(''),
    );
  return {
    adapter,
    append,
    enable,
    dropCursor: (sourceKey: string) => {
      const connection = new DatabaseSync(join(sandbox, 'test.sqlite'));
      connection
        .prepare('DELETE FROM ingestion_cursors WHERE source_key = ?;')
        .run(sourceKey);
      connection.close();
    },
    persistence,
    project,
    projectRoot,
    register,
    transcriptDir,
    sync: () => adapter.syncProject(project),
    advance: (ms: number) => {
      nowMs += ms;
    },
    graph: (sessionId = PARENT) =>
      new GetSessionGraphUseCase(persistence).execute({
        projectId: project.id,
        sessionId,
      }),
    sessions: () =>
      new ListSessionsUseCase(persistence.sessions, persistence.events).execute(
        project.id,
      ),
    events: (sessionId: string) =>
      persistence.events
        .query({
          projectId: project.id,
          sessionId,
          order: 'asc',
          limit: 500,
        })
        .map(({ event }) => event),
  };
}

type Context = ReturnType<typeof setup>;

function claudeWriter(context: Context, sessionId = PARENT) {
  const path = join(context.transcriptDir, `${sessionId}.jsonl`);
  let count = 0;
  const base = () => {
    count += 1;
    return {
      uuid: `${sessionId}-${count}`,
      sessionId,
      cwd: context.projectRoot,
    };
  };
  return {
    user: (content: unknown, extra: Row = {}) =>
      context.append(path, [
        {
          type: 'user',
          ...base(),
          message: { role: 'user', content },
          ...extra,
        },
      ]),
    say: (text: string, extra: Row = {}) =>
      context.append(path, [
        {
          type: 'assistant',
          ...base(),
          message: {
            role: 'assistant',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text }],
          },
          ...extra,
        },
      ]),
    call: (id: string, name: string, input: Row) =>
      context.append(path, [
        {
          type: 'assistant',
          ...base(),
          message: {
            role: 'assistant',
            stop_reason: 'tool_use',
            content: [{ type: 'tool_use', id, name, input }],
          },
        },
      ]),
    result: (id: string, content: string, toolUseResult?: Row) =>
      context.append(path, [
        {
          type: 'user',
          ...base(),
          message: {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: id, content }],
          },
          ...(toolUseResult ? { toolUseResult } : {}),
        },
      ]),
    attach: (attachment: Row) =>
      context.append(path, [{ type: 'attachment', ...base(), attachment }]),
  };
}

function childWriter(context: Context, meta: Row | null, folder = '') {
  const directory = join(context.transcriptDir, PARENT, 'subagents', folder);
  mkdirSync(directory, { recursive: true });
  const metaPath = join(directory, `agent-${CHILD}.meta.json`);
  if (meta) {
    writeFileSync(metaPath, JSON.stringify(meta));
  }
  const path = join(directory, `agent-${CHILD}.jsonl`);
  const row = (type: string, content: unknown, stop?: string): Row => ({
    type,
    uuid: `child-${Math.random()}`,
    sessionId: PARENT,
    isSidechain: true,
    cwd: context.projectRoot,
    message: { role: type, content, ...(stop ? { stop_reason: stop } : {}) },
  });
  return {
    metaPath,
    prompt: (text: string) => context.append(path, [row('user', text)]),
    handback: (message: string) =>
      context.append(path, [
        row(
          'assistant',
          [
            {
              type: 'tool_use',
              id: 'hb1',
              name: 'SubagentHandback',
              input: { message },
            },
          ],
          'tool_use',
        ),
        row('user', [
          { type: 'tool_result', tool_use_id: 'hb1', content: 'ok' },
        ]),
      ]),
  };
}

const DELEGATION = {
  description: 'Revisar código',
  subagent_type: 'reviewer',
  prompt: 'Revise',
};

function subagents(context: Context) {
  return context
    .graph()
    ?.actors.filter(({ kind }) => kind === 'subagent')
    .map(({ label, sublabel, status, phase }) => ({
      label,
      sublabel,
      status,
      phase,
    }));
}

function prompts(context: Context, sessionId = PARENT) {
  return context
    .events(sessionId)
    .filter(
      ({ type, actor }) =>
        type === 'agent.message.received' && actor?.kind === 'user',
    )
    .map(({ data }) => data.summary);
}

describe('Claude Code ao vivo', () => {
  it('mostra o subagente assim que é pedido e o troca pelo real', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    parent.user('Revise o projeto');
    parent.call('t1', 'Agent', DELEGATION);
    context.sync();
    expect(subagents(context)).toEqual([
      {
        label: 'Revisar código',
        sublabel: 'reviewer',
        status: 'running',
        phase: 'waiting',
      },
    ]);
    expect(
      context.graph()?.edges.some(({ hasDelegation }) => hasDelegation),
    ).toBe(true);

    childWriter(context, {
      agentType: 'reviewer',
      description: 'Revisar código',
      toolUseId: 't1',
    }).prompt('Revise');
    context.sync();
    expect(subagents(context)).toEqual([
      {
        label: 'Revisar código',
        sublabel: 'reviewer',
        status: 'running',
        phase: undefined,
      },
    ]);
  });

  it('espera os metadados antes de batizar o subagente', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    parent.user('Revise');
    parent.call('t1', 'Agent', DELEGATION);
    context.advance(-57_000);
    const child = childWriter(context, null);
    child.prompt('Revise');
    context.sync();
    expect(subagents(context)?.[0]?.phase).toBe('waiting');
    writeFileSync(
      child.metaPath,
      JSON.stringify({ description: 'Revisar código', toolUseId: 't1' }),
    );
    context.sync();
    expect(subagents(context)).toMatchObject([
      { label: 'Revisar código', phase: undefined },
    ]);
  });

  it('conclui um turno que termina em ferramenta após 2 minutos parado', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    const status = () => context.persistence.sessions.findById(PARENT)?.status;
    const path = join(context.transcriptDir, `${PARENT}.jsonl`);
    const settle = () => {
      utimesSync(path, new Date(START_MS), new Date(START_MS));
      context.sync();
    };
    parent.user('Teste');
    parent.call('t1', 'Bash', { command: 'npm test' });
    context.advance(3 * 60_000);
    settle();
    expect(status()).toBe('running');

    parent.result('t1', 'ok');
    settle();
    expect(status()).toBe('completed');

    // A sessão volta a rodar quando o agente chama outra ferramenta.
    context.advance(-4 * 60_000);
    parent.call('t2', 'Bash', { command: 'npm test' });
    context.sync();
    expect(status()).toBe('running');
  });

  it('não conta como pedido o aviso interno que abre a sessão', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    parent.user('<relay from="coordinator"><note>nota</note></relay>', {
      isMeta: true,
      origin: { kind: 'task-notification' },
    });
    parent.user('Primeiro pedido', { origin: { kind: 'human' } });
    context.sync();
    expect(prompts(context)).toEqual(['Primeiro pedido']);
  });

  it('não transforma repasses em pedido quando só o aviso abriu a sessão', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    const notice = { isMeta: true, origin: { kind: 'task-notification' } };
    parent.user('<relay from="coordinator"><note>nota</note></relay>', notice);
    parent.call('t1', 'Bash', { command: 'npm test' });
    parent.user('Continue', { origin: { kind: 'auto-continuation' } });
    parent.user('Andamento', {
      isMeta: true,
      origin: { kind: 'peer', senderTaskId: CHILD, handback: false },
    });
    context.sync();
    expect(prompts(context)).toEqual([]);
    expect(
      context
        .events(PARENT)
        .find(({ type }) => type === 'agent.message.received')?.actor?.kind,
    ).toBe('subagent');
  });

  it('mostra a resposta entregue por SubagentHandback e conclui o subagente', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    parent.user('Revise');
    parent.call('t1', 'Agent', DELEGATION);
    parent.result('t1', 'lançado', {
      agentId: CHILD,
      status: 'async_launched',
    });
    const child = childWriter(context, {
      agentType: 'reviewer',
      description: 'Revisar código',
      toolUseId: 't1',
    });
    child.prompt('Revise');
    context.sync();
    child.handback('Encontrei dois problemas.');
    // Cópia da mesma entrega na sessão do pai: não pode duplicar a resposta.
    parent.attach({
      type: 'queued_command',
      commandMode: 'prompt',
      isMeta: true,
      prompt:
        '<agent-message from="x">Encontrei dois problemas.</agent-message>',
      origin: { kind: 'peer', senderTaskId: CHILD, handback: true },
    });
    context.sync();

    const graph = context.graph();
    expect(
      graph?.messages
        .filter(({ fromNodeId }) => fromNodeId === CHILD)
        .map(({ toNodeId, summary }) => [toNodeId, summary]),
    ).toEqual([[PARENT, 'Encontrei dois problemas.']]);
    expect(subagents(context)?.[0]?.status).toBe('completed');
    expect(prompts(context)).toEqual(['Revise']);
    expect(context.sessions()).toHaveLength(1);
  });

  it('usa os metadados para encerrar um subagente interrompido', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    parent.user('Revise');
    childWriter(context, {
      description: 'Revisar',
      stoppedByUser: true,
    }).prompt('Revise');
    context.sync();
    context.sync();
    expect(context.persistence.sessions.findById(CHILD)?.status).toBe(
      'completed',
    );
    expect(context.events(CHILD).at(-1)?.data.terminationReason).toBe(
      'interrupted',
    );
  });

  it('encontra subagentes em subpastas de fluxos de trabalho', () => {
    const context = setup('claude-code');
    claudeWriter(context).user('Rode o fluxo');
    childWriter(
      context,
      { description: 'Etapa' },
      join('workflows', 'wf-1'),
    ).prompt('Etapa 1');
    context.sync();
    expect(subagents(context)).toMatchObject([{ label: 'Etapa' }]);
  });

  it('não cria turnos para avisos, comandos locais ou repasses de agentes', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    parent.user('Primeiro pedido');
    parent.say('Pronto.');
    parent.user('<command-name>/model</command-name>');
    parent.user('<local-command-stdout>Modelo trocado</local-command-stdout>');
    parent.user('Permission granted for tool', {
      origin: { kind: 'auto-continuation' },
      isMeta: true,
    });
    parent.user('Andamento do agente', {
      origin: { kind: 'peer', senderTaskId: CHILD, handback: false },
      isMeta: true,
    });
    parent.user('<relay from="coordinator"><note>nota</note></relay>', {
      origin: { kind: 'task-notification' },
    });
    context.sync();
    expect(prompts(context)).toEqual(['Primeiro pedido']);

    parent.attach({
      type: 'queued_command',
      commandMode: 'prompt',
      prompt: 'Faça também um teste',
      origin: { kind: 'human' },
    });
    parent.user(
      '<relay from="coordinator"><cited author="user">Aprovado &amp; pode seguir</cited><note>nota</note></relay>',
      { origin: { kind: 'task-notification' } },
    );
    parent.user('<command-name>/review</command-name>');
    parent.say('Revisado.');
    context.sync();
    expect(prompts(context)).toEqual([
      'Primeiro pedido',
      'Faça também um teste',
      'Aprovado & pode seguir',
      '/review',
    ]);
  });

  it('volta de um erro da API e mantém ferramentas em andamento', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    const status = () => context.persistence.sessions.findById(PARENT)?.status;
    parent.user('Teste');
    parent.call('t1', 'Bash', { command: 'npm test' });
    parent.say('API Error', { isApiErrorMessage: true });
    context.sync();
    expect(status()).toBe('failed');
    parent.result('t1', 'ok');
    parent.say('Terminei.');
    context.sync();
    expect(status()).toBe('completed');
    expect(
      context.events(PARENT).find(({ type }) => type === 'tool.completed')?.data
        .toolName,
    ).toBe('Bash');
  });

  it('avisa que o turno foi interrompido e ignora histórico de bifurcação', () => {
    const context = setup('claude-code');
    const parent = claudeWriter(context);
    parent.user('Copiado', { forkedFrom: { sessionId: 'outra' } });
    parent.user('Novo pedido');
    parent.user('[Request interrupted by user]');
    context.sync();
    expect(prompts(context)).toEqual(['Novo pedido']);
    expect(context.graph()?.incompleteDataReasons).toContain(
      'Interrompida pelo usuário.',
    );
  });

  it('entrega a sessão ao projeto capturado mais específico', () => {
    const context = setup('claude-code');
    const nestedRoot = join(context.projectRoot, 'packages', 'web');
    mkdirSync(nestedRoot, { recursive: true });
    const nested = context.register('web', nestedRoot);
    claudeWriter(context).user('No pacote', { cwd: nestedRoot });
    context.enable(nested);
    expect(context.sync().sessionsDiscovered).toBe(0);
    context.adapter.uninstall(nested);
    expect(context.sync().sessionsDiscovered).toBe(1);
  });

  it('divide uma importação grande em ciclos sem perder nem repetir eventos', () => {
    const context = setup('claude-code', 1);
    const parent = claudeWriter(context);
    parent.user('Grande');
    for (let index = 0; index < 12; index += 1) {
      parent.call(`t${index}`, 'Bash', { command: 'x'.repeat(200_000) });
      parent.result(`t${index}`, 'y'.repeat(100_000));
    }
    let cycles = 1;
    while (context.sync().hasPendingData && cycles < 50) {
      cycles += 1;
    }
    expect(cycles).toBeGreaterThan(1);
    expect(cycles).toBeLessThan(50);
    expect(
      context.events(PARENT).filter(({ type }) => type === 'tool.completed'),
    ).toHaveLength(12);
  });
});

describe('Codex ao vivo', () => {
  function codexWriter(context: Context, cwd = context.projectRoot) {
    const path = join(context.transcriptDir, `rollout-x-${THREAD}.jsonl`);
    const write = (type: string, payload: Row) =>
      context.append(path, [{ type, payload }]);
    write('session_meta', { id: THREAD, cwd });
    return {
      event: (payload: Row) => write('event_msg', payload),
      item: (payload: Row) => write('response_item', payload),
      completed: (item: Row) =>
        write('event_msg', { type: 'item_completed', item }),
    };
  }
  const outcomes = (context: Context) =>
    context
      .events(THREAD)
      .filter(({ type }) => type === 'tool.completed' || type === 'tool.failed')
      .map(({ data }) => [data.toolName, data.status]);

  it('marca a falha do turno e a recuperação no turno seguinte', () => {
    const context = setup('codex');
    const codex = codexWriter(context);
    const status = () => context.persistence.sessions.findById(THREAD)?.status;
    codex.event({ type: 'task_started', turn_id: 'a' });
    codex.event({ type: 'user_message', message: 'Teste' });
    codex.event({ type: 'error', message: 'limite' });
    codex.event({ type: 'task_complete', turn_id: 'a' });
    context.sync();
    expect(status()).toBe('failed');
    codex.event({ type: 'task_started', turn_id: 'b' });
    codex.event({ type: 'user_message', message: 'De novo' });
    codex.event({ type: 'task_complete', turn_id: 'b' });
    context.sync();
    expect(status()).toBe('completed');
  });

  it('acompanha script em segundo plano até o resultado', () => {
    const context = setup('codex');
    const codex = codexWriter(context);
    const call = (callId: string, name: string, args: Row) =>
      codex.item({
        type: 'function_call',
        call_id: callId,
        name,
        arguments: JSON.stringify(args),
      });
    const output = (callId: string, text: string) =>
      codex.item({
        type: 'function_call_output',
        call_id: callId,
        output: text,
      });
    codex.event({ type: 'task_started', turn_id: 'a' });
    call('c1', 'exec', { input: 'npm test' });
    output('c1', 'Script running with cell ID 1:2\n');
    context.sync();
    expect(outcomes(context)).toEqual([]);
    call('c2', 'wait', { cell_id: '1:2' });
    output('c2', 'Script failed\nerro');
    context.sync();
    expect(outcomes(context)).toEqual([
      ['exec', 'failed'],
      ['wait', 'failed'],
    ]);
  });

  it('registra MCP, pesquisa na web e mensagem assíncrona, com argumentos curtos', () => {
    const context = setup('codex');
    const codex = codexWriter(context);
    codex.completed({
      type: 'McpToolCall',
      id: 'm1',
      server: 'docs',
      tool: 'search',
      arguments: { query: 'x' },
      status: 'completed',
      result: { content: [{ type: 'text', text: 'nada' }], isError: true },
    });
    codex.completed({ type: 'Extension', id: 'w1', kind: 'web_search' });
    codex.completed({
      type: 'AgentMessage',
      id: 'a1',
      delivery: 'async',
      content: [{ type: 'Text', text: 'Aviso' }],
    });
    codex.completed({
      type: 'CommandExecution',
      id: 'e1',
      command: ['pwsh', '-Command', 'x'.repeat(2000)],
      status: 'completed',
      exit_code: 0,
    });
    context.sync();
    expect(outcomes(context)).toEqual([
      ['docs.search', 'failed'],
      ['web_search', 'succeeded'],
      ['exec_command', 'succeeded'],
    ]);
    const events = context.events(THREAD);
    expect(
      events.find(({ type }) => type === 'agent.message.sent')?.data.summary,
    ).toBe('Aviso');
    const input = events.find(
      ({ type, data }) =>
        type === 'tool.started' && data.toolName === 'exec_command',
    )?.data.input;
    expect(JSON.stringify(input).length).toBeLessThan(320);
  });

  it('associa worktrees de fora da pasta e lê rollouts compactados', () => {
    const context = setup('codex');
    const worktree = join(context.projectRoot, '..', 'worktrees', 'ab12');
    mkdirSync(worktree, { recursive: true });
    writeFileSync(
      join(worktree, '.git'),
      `gitdir: ${join(context.projectRoot, '.git', 'worktrees', 'ab12')}\n`,
    );
    codexWriter(context, worktree).event({
      type: 'user_message',
      message: 'No worktree',
    });
    const compressedId = '44444444-4444-4444-8444-444444444444';
    writeFileSync(
      join(context.transcriptDir, `rollout-y-${compressedId}.jsonl.zst`),
      zstdCompressSync(
        Buffer.from(
          [
            {
              type: 'session_meta',
              payload: { id: compressedId, cwd: context.projectRoot },
            },
            {
              type: 'event_msg',
              payload: { type: 'user_message', message: 'Compactado' },
            },
          ]
            .map(
              (row) =>
                `${JSON.stringify({ timestamp: '2026-12-22T01:00:00.000Z', ...row })}\n`,
            )
            .join(''),
        ),
      ),
    );
    expect(context.sync().sessionsDiscovered).toBe(2);
    expect(prompts(context, THREAD)).toEqual(['No worktree']);
    expect(prompts(context, compressedId)).toEqual(['Compactado']);
    expect(context.sync()).toMatchObject({ eventsAccepted: 0, sourcesRead: 0 });
  });

  it('não duplica prompts da versão anterior quando o Codex compacta e descompacta o arquivo', () => {
    const context = setup('codex');
    const path = join(context.transcriptDir, `rollout-x-${THREAD}.jsonl`);
    const rows = [
      {
        type: 'session_meta',
        payload: { id: THREAD, cwd: context.projectRoot },
      },
      {
        type: 'event_msg',
        payload: { type: 'user_message', message: 'Antigo' },
      },
      { type: 'event_msg', payload: { type: 'user_message', message: 'Novo' } },
    ].map((row, index) => ({
      timestamp: `2026-12-22T01:00:0${index}.000Z`,
      ...row,
    }));
    const content = rows.map((row) => `${JSON.stringify(row)}\n`).join('');
    // Como a versão 0.1.0 gravava: identificador pelo número da linha.
    new IngestEventsUseCase(context.persistence, sha256Hex).execute([
      {
        nativeId: `cx:${THREAD}:line:2:prompt`,
        source: { harness: 'codex', adapterVersion: '0.1.0' },
        projectId: context.project.id,
        sessionId: THREAD,
        occurredAt: rows[1]?.timestamp,
        actor: { kind: 'user' },
        type: 'agent.message.received',
        data: { summary: 'Antigo', visibility: 'summary' },
        fidelity: 'native',
      },
    ]);
    const compressed = zstdCompressSync(Buffer.from(content));
    writeFileSync(`${path}.zst`, compressed);
    context.sync();
    expect(prompts(context, THREAD)).toEqual(['Antigo', 'Novo']);

    rmSync(`${path}.zst`);
    writeFileSync(path, content);
    context.append(path, [
      {
        timestamp: '2026-12-22T01:00:09.000Z',
        type: 'event_msg',
        payload: { type: 'user_message', message: 'Depois' },
      },
    ]);
    const summary = context.sync();
    expect(summary.diagnosticsEmitted).toBe(0);
    expect(prompts(context, THREAD).sort()).toEqual([
      'Antigo',
      'Depois',
      'Novo',
    ]);
  });

  it('relê um transcript do Claude Code sem duplicar eventos', () => {
    const context = setup('claude-code');
    const writer = claudeWriter(context);
    writer.user('Oi');
    writer.say('Olá');
    context.sync();
    const before = context.events(PARENT).length;
    const key = `claude-code:transcript:v3:${context.project.id}:${PARENT}`;
    const cursor = context.persistence.cursors.findByKey(key);
    if (!cursor) {
      throw new Error('O cursor deveria existir.');
    }
    context.persistence.cursors.save({
      ...cursor,
      byteOffset: 0,
      lineNumber: 0,
      fileSize: 0,
    });
    expect(context.sync().duplicatesSkipped).toBeGreaterThan(0);
    expect(context.events(PARENT)).toHaveLength(before);
  });

  it.each(['claude-code', 'codex'] as const)(
    '%s: não traz de volta uma sessão excluída ao atualizar ou mudar o formato',
    (harness) => {
      const context = setup(harness);
      const { cursors, history } = context.persistence;
      const isCodex = harness === 'codex';
      const sessionId = isCodex ? THREAD : PARENT;
      const path = join(
        context.transcriptDir,
        isCodex ? `rollout-x-${THREAD}.jsonl` : `${PARENT}.jsonl`,
      );
      if (isCodex) {
        context.append(path, [
          {
            type: 'session_meta',
            payload: { id: THREAD, cwd: context.projectRoot },
          },
          {
            type: 'event_msg',
            payload: { type: 'user_message', message: 'Excluído' },
          },
        ]);
      } else {
        claudeWriter(context).user('Excluído');
      }
      context.sync();
      const suffix = `${context.project.id}:${sessionId}`;
      const current = cursors.findByKey(
        `${harness}:transcript:${isCodex ? 'v2' : 'v3'}:${suffix}`,
      );
      if (!current) {
        throw new Error('O cursor deveria existir.');
      }
      history.deleteSessionWithEvents(context.project.id, sessionId);
      expect(context.events(sessionId)).toEqual([]);

      if (isCodex) {
        const content = readFileSync(path);
        rmSync(path);
        writeFileSync(`${path}.zst`, zstdCompressSync(content));
        context.sync();
        expect(context.events(sessionId)).toEqual([]);
        rmSync(`${path}.zst`);
        writeFileSync(path, content);
      } else {
        // Banco da versão anterior: só existe o cursor com a chave antiga.
        cursors.save({
          ...current,
          sourceKey: `${harness}:transcript:${suffix}`,
        });
        context.dropCursor(current.sourceKey);
      }
      context.sync();
      expect(context.events(sessionId)).toEqual([]);
      expect(context.sync()).toMatchObject({ sourcesRead: 0 });
    },
  );

  it('lê o cabeçalho de um rollout compactado maior que o trecho inicial', () => {
    const context = setup('codex');
    const rows = [
      {
        type: 'session_meta',
        payload: { id: THREAD, cwd: context.projectRoot },
      },
      {
        type: 'event_msg',
        payload: { type: 'user_message', message: 'Grande' },
      },
      ...Array.from({ length: 40 }, () => ({
        type: 'ignorado',
        payload: { data: randomBytes(12_000).toString('base64') },
      })),
    ];
    const compressed = zstdCompressSync(
      Buffer.from(
        rows
          .map(
            (row) =>
              `${JSON.stringify({ timestamp: '2026-12-22T01:00:00.000Z', ...row })}\n`,
          )
          .join(''),
      ),
    );
    expect(compressed.length).toBeGreaterThan(300 * 1024);
    writeFileSync(
      join(context.transcriptDir, `rollout-x-${THREAD}.jsonl.zst`),
      compressed,
    );
    context.sync();
    expect(prompts(context, THREAD)).toEqual(['Grande']);
  });
});

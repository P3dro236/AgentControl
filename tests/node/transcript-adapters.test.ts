import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createClaudeCodeAdapter } from '../../src/adapters/harness/claude-code';
import { createCodexAdapter } from '../../src/adapters/harness/codex';
import { isPathWithinRoots } from '../../src/adapters/harness/transcript/source-files';
import type { DetailProfile } from '../../src/core/domain/integration';
import { GetSessionGraphUseCase } from '../../src/core/use-cases/get-session-graph';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import {
  ListSessionsUseCase,
  QueryEventsUseCase,
} from '../../src/core/use-cases/query-events';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

// Fixtures: sessões reais do Claude Code 2.1.354 e do Codex 0.179.0, executadas contra um
// servidor de modelo local e com o caminho do projeto anonimizado.
const FIXTURES = resolve(process.cwd(), 'tests/fixtures');
const FIXTURE_ROOT = '/workspace/demo-app';
const FIXTURE_TIME = Date.parse('2026-12-22T01:36:20.000Z');

const CLAUDE_SESSION = '67458d3d-1171-4af1-90ca-7c7e2d56a01f';
const CLAUDE_CHILD = 'a8c04f2aec6b6ec43';
const CLAUDE_NESTED = 'ef27689f-a0b9-488a-b5e0-08dafcb6e0f0';
const CLAUDE_BACKGROUND_CHILD = 'a7f3db0b42d2c6612';
const CLAUDE_GRANDCHILD = 'a64e830721bf47537';
const CODEX_V1 = '01a29b61-d2b6-7ea2-ade2-109d67dccab3';
const CODEX_V1_CHILD = '01a29b61-d393-7361-a908-067ce43069bc';
const CODEX_V2 = '01a29b62-23bd-7f62-a21a-b45d911dfcc5';
const CODEX_V2_CHILD = '01a29b62-2485-7550-a0c1-75b421b36ba7';
const CODEX_FORK_PARENT = '01a29b63-d403-7a62-9d8f-8905ae175a3e';
const CODEX_FORK_CHILD = '01a29b63-d57f-70b3-8c9f-3d1e14901d09';

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

type HarnessId = 'claude-code' | 'codex';

function encodeDirectory(rootPath: string): string {
  return rootPath.replace(/[^a-zA-Z0-9]/g, '-');
}

/** Regrava o caminho anonimizado para o projeto temporário e fixa o mtime. */
function rewriteTree(
  directory: string,
  projectRoot: string,
  from = FIXTURE_ROOT,
): void {
  // No JSON, as barras dos caminhos do Windows vêm escapadas.
  const escapeJson = (value: string) => JSON.stringify(value).slice(1, -1);
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      rewriteTree(path, projectRoot, from);
    } else {
      writeFileSync(
        path,
        readFileSync(path, 'utf8').replaceAll(
          escapeJson(from),
          escapeJson(projectRoot),
        ),
      );
      utimesSync(path, FIXTURE_TIME / 1000, FIXTURE_TIME / 1000);
    }
  }
}

function setup(harness: HarnessId, fixtures: readonly string[]) {
  const sandbox = mkdtempSync(join(tmpdir(), 'ac-transcripts-'));
  cleanups.push(() => rmSync(sandbox, { recursive: true, force: true }));
  const projectRoot = join(sandbox, 'demo-app');
  const home = join(sandbox, 'home');
  mkdirSync(projectRoot);
  const transcriptDir =
    harness === 'claude-code'
      ? join(home, 'projects', encodeDirectory(projectRoot))
      : join(home, 'sessions', '2026', '12', '22');
  mkdirSync(transcriptDir, { recursive: true });
  for (const fixture of fixtures) {
    cpSync(join(FIXTURES, harness, fixture), transcriptDir, {
      recursive: true,
    });
  }
  rewriteTree(transcriptDir, projectRoot);

  const persistence = new SqlitePersistence(join(sandbox, 'test.sqlite'));
  persistence.migrate(ALL_MIGRATIONS);
  cleanups.push(() => persistence.close());
  const { project } = new RegisterProjectUseCase(
    persistence.projects,
    sha256Hex,
  ).execute({ name: 'demo', rootPath: projectRoot });
  const ingestEvents = new IngestEventsUseCase(persistence, sha256Hex);
  let nowMs = FIXTURE_TIME;
  const createAdapter = () => {
    const options = { persistence, ingestEvents, now: () => new Date(nowMs) };
    return harness === 'claude-code'
      ? createClaudeCodeAdapter({ ...options, configDir: home })
      : createCodexAdapter({ ...options, codexHome: home });
  };
  const adapter = createAdapter();
  const enable = (detailProfile: DetailProfile = 'detailed') =>
    adapter.applyConfiguration({
      project,
      detailProfile,
      enableDiagnosticRule: false,
      authorized: true,
    });
  const events = (sessionId?: string) =>
    persistence.events
      .query({
        projectId: project.id,
        ...(sessionId ? { sessionId } : {}),
        order: 'asc',
        limit: 500,
      })
      .map(({ event }) => event);
  return {
    adapter,
    createAdapter,
    enable,
    events,
    home,
    persistence,
    project,
    projectRoot,
    transcriptDir,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

type Context = ReturnType<typeof setup>;

function toolOutcomes(context: Context, sessionId: string) {
  return context
    .events(sessionId)
    .filter(({ type }) => type === 'tool.completed' || type === 'tool.failed')
    .map(({ data }) => [data.toolName, data.status]);
}

function fileChanges(context: Context, sessionId: string) {
  return context
    .events(sessionId)
    .filter(({ type }) => type.startsWith('file.'))
    .map(({ type, data }) => [type, basename(String(data.path))])
    .sort();
}

function usageRecords(context: Context) {
  const { persistence, project } = context;
  return persistence.usage.listBySessions(
    project.id,
    persistence.sessions.listByProject(project.id).map(({ id }) => id),
  );
}

function delegations(context: Context) {
  return context
    .events()
    .filter(({ type }) => type === 'agent.delegated')
    .map(({ data }) => [data.fromAgentId, data.toAgentId, data.role]);
}

describe.each([
  ['claude-code', 'foreground-subagent', CLAUDE_SESSION],
  ['codex', 'collab-v1', CODEX_V1],
] as const)('adaptador somente leitura: %s', (harness, fixture, sessionId) => {
  it('não lê nada sem autorização e não altera arquivos ao configurar', () => {
    const context = setup(harness, [fixture]);
    const { adapter, project } = context;
    expect(adapter.syncProject(project)).toMatchObject({
      sessionsDiscovered: 0,
      eventsAccepted: 0,
    });
    const options = {
      project,
      detailProfile: 'essential' as const,
      enableDiagnosticRule: true,
    };
    expect(() =>
      adapter.applyConfiguration({ ...options, authorized: false }),
    ).toThrow(/Autorização explícita/);
    expect(adapter.previewConfiguration(options)).toMatchObject({
      harness,
      files: [],
      mayIncreaseTokens: false,
      enableDiagnosticRule: false,
    });
    expect(
      adapter.applyConfiguration({ ...options, authorized: true }),
    ).toMatchObject({ harness, enableDiagnosticRule: false });
    expect(readdirSync(context.projectRoot)).toEqual([]);
    expect(adapter.detect().detected).toBe(true);
  });

  it('é idempotente, retoma após reinício e guarda os tokens fora dos eventos', () => {
    const context = setup(harness, [fixture]);
    context.enable('diagnostic');
    const first = context.adapter.syncProject(context.project);
    expect(first).toMatchObject({
      sessionsDiscovered: 2,
      diagnosticsEmitted: 0,
      duplicatesSkipped: 0,
    });
    const count = context.events().length;
    const responses = usageRecords(context).length;
    expect(responses).toBeGreaterThan(0);
    expect(first.eventsAccepted).toBe(count + responses);
    expect(
      context.createAdapter().syncProject(context.project).eventsAccepted,
    ).toBe(0);
    expect(context.events()).toHaveLength(count);
    expect(JSON.stringify(context.events())).not.toMatch(
      /input_tokens|output_tokens|total_tokens|inputTokens/,
    );
    expect(usageRecords(context)).toHaveLength(responses);
  });

  it('produz o mesmo resultado lendo linha a linha com reinícios', () => {
    const whole = setup(harness, [fixture]);
    whole.enable();
    whole.adapter.syncProject(whole.project);

    const partial = setup(harness, [fixture]);
    partial.enable();
    const fileName = readdirSync(partial.transcriptDir).find((name) =>
      name.endsWith(`${sessionId}.jsonl`),
    );
    const path = join(partial.transcriptDir, String(fileName));
    const lines = readFileSync(path, 'utf8').trimEnd().split('\n');
    writeFileSync(path, '');
    for (const line of lines) {
      const middle = Math.floor(line.length / 2);
      appendFileSync(path, line.slice(0, middle));
      partial.createAdapter().syncProject(partial.project);
      appendFileSync(path, `${line.slice(middle)}\n`);
      partial.createAdapter().syncProject(partial.project);
    }
    const summarize = (context: Context) =>
      context
        .events(sessionId)
        .filter(({ fidelity }) => fidelity !== 'inferred')
        .map(
          ({ type, data }) =>
            `${type}:${data.toolName ?? ''}:${data.status ?? ''}`,
        )
        .sort();
    expect(summarize(partial)).toEqual(summarize(whole));
  });

  it('não grava texto no perfil essencial', () => {
    const context = setup(harness, [fixture]);
    context.enable('essential');
    context.adapter.syncProject(context.project);
    const serialized = JSON.stringify(context.events());
    expect(serialized).not.toContain('Crie e revise');
    expect(serialized).not.toContain('Tudo pronto');
    expect(serialized).not.toContain('SUBTASK');
    expect(
      context.persistence.sessions.findById(sessionId)?.title,
    ).toBeUndefined();
  });

  it('registra linha malformada como diagnóstico e continua', () => {
    const context = setup(harness, [fixture]);
    const fileName = readdirSync(context.transcriptDir).find((name) =>
      name.endsWith(`${sessionId}.jsonl`),
    );
    appendFileSync(
      join(context.transcriptDir, String(fileName)),
      '{quebrada\n',
    );
    context.enable();
    expect(
      context.adapter.syncProject(context.project).diagnosticsEmitted,
    ).toBe(1);
  });

  it('remove a integração sem apagar o histórico', () => {
    const context = setup(harness, [fixture]);
    context.enable();
    context.adapter.syncProject(context.project);
    context.adapter.uninstall(context.project);
    expect(
      context.persistence.integrations.findByProjectAndHarness(
        context.project.id,
        harness,
      ),
    ).toBeNull();
    expect(context.events().length).toBeGreaterThan(0);
  });
});

describe('Claude Code', () => {
  it('traduz prompt, ferramentas, arquivos, falha e subagente', () => {
    const context = setup('claude-code', ['foreground-subagent']);
    context.enable();
    context.adapter.syncProject(context.project);

    expect(context.persistence.sessions.findById(CLAUDE_SESSION)).toMatchObject(
      {
        harness: 'claude-code',
        status: 'completed',
        title: 'Crie e revise um arquivo',
        observedLate: false,
      },
    );
    expect(toolOutcomes(context, CLAUDE_SESSION)).toEqual([
      ['Write', 'succeeded'],
      ['Read', 'succeeded'],
      ['Edit', 'succeeded'],
      ['Bash', 'failed'],
      ['Agent', 'succeeded'],
    ]);
    expect(toolOutcomes(context, CLAUDE_CHILD)).toEqual([
      ['Bash', 'succeeded'],
    ]);
    expect(fileChanges(context, CLAUDE_SESSION)).toEqual([
      ['file.created', 'a.txt'],
      ['file.modified', 'a.txt'],
    ]);
    expect(delegations(context)).toEqual([
      [CLAUDE_SESSION, CLAUDE_CHILD, 'Revisar arquivo'],
    ]);
    expect(context.persistence.sessions.findById(CLAUDE_CHILD)?.status).toBe(
      'completed',
    );
  });

  it('projeta o subagente dentro do grafo e o esconde da lista de sessões', () => {
    const context = setup('claude-code', ['foreground-subagent']);
    context.enable();
    context.adapter.syncProject(context.project);
    const { persistence, project } = context;
    const listed = new ListSessionsUseCase(
      persistence.sessions,
      persistence.events,
    ).execute(project.id);
    expect(listed.map(({ id }) => id)).toEqual([CLAUDE_SESSION]);
    const graph = new GetSessionGraphUseCase(persistence).execute({
      projectId: project.id,
      sessionId: CLAUDE_SESSION,
    });
    expect(
      graph?.actors.map(({ id, kind, label }) => [id, kind, label]).sort(),
    ).toEqual(
      [
        [CLAUDE_SESSION, 'agent', 'Agente principal'],
        [CLAUDE_CHILD, 'subagent', 'Revisar arquivo'],
        ['user', 'user', 'Usuário'],
      ].sort(),
    );
  });

  it('liga subagente em segundo plano e neto ao agente que os criou', () => {
    const context = setup('claude-code', ['nested-background']);
    context.enable();
    context.adapter.syncProject(context.project);
    expect(delegations(context)).toEqual(
      expect.arrayContaining([
        [CLAUDE_NESTED, CLAUDE_BACKGROUND_CHILD, 'Revisar em segundo plano'],
        [CLAUDE_BACKGROUND_CHILD, CLAUDE_GRANDCHILD, 'Neto'],
      ]),
    );
    expect(delegations(context)).toHaveLength(2);
  });

  it('ignora textos do harness, sidechain sem dono e projeto de nome parecido', () => {
    const context = setup('claude-code', []);
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const row = (extra: Record<string, unknown>, second: number) =>
      JSON.stringify({
        type: 'user',
        uuid: `u${second}`,
        timestamp: `2026-12-22T01:00:${String(second).padStart(2, '0')}.000Z`,
        cwd: context.projectRoot,
        sessionId,
        ...extra,
      });
    const user = (content: string) => ({ message: { role: 'user', content } });
    writeFileSync(
      join(context.transcriptDir, `${sessionId}.jsonl`),
      `${[
        row({ ...user('meta'), isMeta: true }, 1),
        row(user('<local-command-stdout>x</local-command-stdout>'), 2),
        row(user('<task-notification>x</task-notification>'), 3),
        row({ ...user('de outro agente'), isSidechain: true }, 4),
        row(
          user(
            '<command-name>/review</command-name><command-args>42</command-args>',
          ),
          5,
        ),
        row(user('[Request interrupted by user]'), 6),
      ].join('\n')}\n`,
    );
    const siblingId = '22222222-2222-4222-8222-222222222222';
    const siblingDir = `${context.transcriptDir}-2`;
    mkdirSync(siblingDir);
    writeFileSync(
      join(siblingDir, `${siblingId}.jsonl`),
      `${row({ ...user('outro projeto'), cwd: `${context.projectRoot}-2` }, 1)}\n`,
    );
    context.enable();
    expect(
      context.adapter.syncProject(context.project).sessionsDiscovered,
    ).toBe(1);
    expect(
      context
        .events(sessionId)
        .filter(({ type }) => type === 'agent.message.received')
        .map(({ data }) => data.summary),
    ).toEqual(['/review 42']);
    expect(context.persistence.sessions.findById(sessionId)).toMatchObject({
      status: 'completed',
      title: '/review 42',
    });
  });

  it('encerra por inferência uma sessão abandonada, sem tocar nas ativas', () => {
    const context = setup('claude-code', ['foreground-subagent']);
    const path = join(context.transcriptDir, `${CLAUDE_SESSION}.jsonl`);
    const lines = readFileSync(path, 'utf8').trimEnd().split('\n');
    // Corta antes do resultado do subagente: a chamada fica em aberto.
    const lastResult = lines.findLastIndex((line) =>
      line.includes('"tool_result"'),
    );
    writeFileSync(path, `${lines.slice(0, lastResult).join('\n')}\n`);
    utimesSync(path, FIXTURE_TIME / 1000, FIXTURE_TIME / 1000);
    context.enable();
    context.adapter.syncProject(context.project);
    const status = () =>
      context.persistence.sessions.findById(CLAUDE_SESSION)?.status;
    expect(status()).toBe('running');
    context.advance(5 * 60 * 1000);
    context.adapter.syncProject(context.project);
    expect(status()).toBe('running');
    context.advance(11 * 60 * 1000);
    context.adapter.syncProject(context.project);
    expect(status()).toBe('completed');
    expect(context.events(CLAUDE_SESSION).at(-1)).toMatchObject({
      fidelity: 'inferred',
      data: { terminationReason: 'transcript-inactive' },
    });
  });
});

describe('Codex', () => {
  it('traduz chamadas diretas, patch, falha e subagente (colaboração v1)', () => {
    const context = setup('codex', ['collab-v1']);
    context.enable();
    context.adapter.syncProject(context.project);
    expect(context.persistence.sessions.findById(CODEX_V1)).toMatchObject({
      harness: 'codex',
      status: 'completed',
      title: 'Crie e revise um arquivo',
    });
    expect(toolOutcomes(context, CODEX_V1)).toEqual([
      ['exec_command', 'succeeded'],
      ['apply_patch', 'succeeded'],
      ['spawn_agent', 'unknown'],
      ['exec_command', 'failed'],
    ]);
    expect(fileChanges(context, CODEX_V1)).toEqual([
      ['file.created', 'b.txt'],
      ['file.modified', 'a.txt'],
    ]);
    expect(delegations(context)).toEqual([
      [CODEX_V1, CODEX_V1_CHILD, 'Einstein'],
    ]);
    expect(
      context
        .events(CODEX_V1)
        .some(
          ({ type, actor }) =>
            type === 'agent.completed' && actor?.id === CODEX_V1_CHILD,
        ),
    ).toBe(true);
  });

  it('registra ferramentas aninhadas em exec e não expõe texto cifrado (v2)', () => {
    const context = setup('codex', ['code-mode-v2']);
    context.enable('diagnostic');
    context.adapter.syncProject(context.project);
    const outcomes = toolOutcomes(context, CODEX_V2);
    expect(outcomes).toHaveLength(7);
    expect(outcomes).toEqual(
      expect.arrayContaining([
        ['exec', 'succeeded'],
        ['exec_command', 'succeeded'],
        ['exec_command', 'failed'],
        ['apply_patch', 'succeeded'],
      ]),
    );
    expect(fileChanges(context, CODEX_V2)).toEqual([
      ['file.created', 'c.txt'],
      ['file.deleted', 'b.txt'],
    ]);
    expect(delegations(context)).toEqual([
      [CODEX_V2, CODEX_V2_CHILD, 'revisor'],
    ]);
    const received = context
      .events(CODEX_V2)
      .find(
        ({ type, actor }) =>
          type === 'agent.message.received' && actor?.id === CODEX_V2_CHILD,
      );
    expect(received?.data.content).toBe('Revisado.');
    const childPrompt = context
      .events(CODEX_V2_CHILD)
      .find(({ type }) => type === 'agent.message.received');
    expect(childPrompt).toMatchObject({
      actor: { id: CODEX_V2, kind: 'agent' },
      data: { visibility: 'metadata-only' },
    });
  });

  it('não atribui ao subagente o histórico copiado do pai em um fork', () => {
    const context = setup('codex', ['forked-subagent']);
    context.enable();
    context.adapter.syncProject(context.project);
    expect(delegations(context)).toEqual([
      [CODEX_FORK_PARENT, CODEX_FORK_CHILD, 'revisor'],
    ]);
    const child = context.events(CODEX_FORK_CHILD);
    expect(child.some(({ actor }) => actor?.kind === 'user')).toBe(false);
    expect(child.filter(({ data }) => data.toolName === 'spawn_agent')).toEqual(
      [],
    );
    expect(
      child.filter(({ type }) => type === 'session.completed'),
    ).toHaveLength(1);
  });

  it('lê o formato antigo sem duplicar o prompt e com patch renomeado', () => {
    const context = setup('codex', []);
    const threadId = '33333333-3333-4333-8333-333333333333';
    const row = (type: string, payload: Record<string, unknown>) =>
      JSON.stringify({ timestamp: '2026-12-22T01:00:00.000Z', type, payload });
    writeFileSync(
      join(context.transcriptDir, `rollout-old-${threadId}.jsonl`),
      `${[
        row('session_meta', { id: threadId, cwd: context.projectRoot }),
        row('event_msg', { type: 'user_message', message: 'Renomeie' }),
        row('response_item', {
          type: 'function_call',
          name: 'shell',
          arguments: '{"command":["ls"]}',
          call_id: 'c1',
        }),
        row('response_item', {
          type: 'function_call_output',
          call_id: 'c1',
          output: '{"output":"","metadata":{"exit_code":2}}',
        }),
        row('event_msg', {
          type: 'patch_apply_end',
          call_id: 'c2',
          success: true,
          changes: {
            'a.ts': { type: 'update', unified_diff: '', move_path: 'b.ts' },
          },
        }),
        row('event_msg', { type: 'agent_message', message: 'Feito' }),
        row('response_item', {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'Feito' }],
        }),
        row('event_msg', { type: 'task_complete' }),
      ].join('\n')}\n`,
    );
    context.enable();
    context.adapter.syncProject(context.project);
    expect(toolOutcomes(context, threadId)).toEqual([
      ['shell', 'failed'],
      ['apply_patch', 'succeeded'],
    ]);
    const events = context.events(threadId);
    expect(events.find(({ type }) => type === 'file.renamed')?.data).toEqual({
      path: 'b.ts',
      previousPath: 'a.ts',
      change: 'renamed',
      source: 'harness',
    });
    expect(
      events.filter(({ type }) => type.startsWith('agent.message')),
    ).toHaveLength(2);
    expect(context.persistence.sessions.findById(threadId)?.status).toBe(
      'completed',
    );
  });

  it.skipIf(process.platform === 'win32')('não segue symlinks', () => {
    const context = setup('codex', ['collab-v1']);
    const outside = join(context.home, 'fora.jsonl');
    const [name] = readdirSync(context.transcriptDir);
    cpSync(join(context.transcriptDir, String(name)), outside);
    rmSync(context.transcriptDir, { recursive: true });
    mkdirSync(context.transcriptDir);
    symlinkSync(outside, join(context.transcriptDir, String(name)));
    context.enable();
    expect(
      context.adapter.syncProject(context.project).sessionsDiscovered,
    ).toBe(0);
  });
});

describe('projeto com caminho do Windows', () => {
  it.each([
    ['claude-code', 'foreground-subagent', CLAUDE_SESSION],
    ['codex', 'collab-v1', CODEX_V1],
  ] as const)('%s encontra e captura as sessões', (harness, fixture, id) => {
    const context = setup(harness, [fixture]);
    const windowsRoot = 'C:\\Users\\Dev\\Desktop\\demo-app';
    // O harness grava a unidade em minúscula; o projeto foi registrado em maiúscula.
    rewriteTree(
      context.transcriptDir,
      'c:\\Users\\Dev\\Desktop\\demo-app',
      context.projectRoot,
    );
    if (harness === 'claude-code') {
      renameSync(
        context.transcriptDir,
        join(context.home, 'projects', encodeDirectory(windowsRoot)),
      );
    }
    const options = {
      persistence: context.persistence,
      ingestEvents: new IngestEventsUseCase(context.persistence, sha256Hex),
      now: () => new Date(FIXTURE_TIME),
      platform: 'win32' as const,
    };
    const adapter =
      harness === 'claude-code'
        ? createClaudeCodeAdapter({ ...options, configDir: context.home })
        : createCodexAdapter({ ...options, codexHome: context.home });
    const project = { ...context.project, rootPath: windowsRoot };
    adapter.applyConfiguration({
      project,
      detailProfile: 'diagnostic',
      enableDiagnosticRule: false,
      authorized: true,
    });
    expect(adapter.syncProject(project).sessionsDiscovered).toBe(2);
    expect(toolOutcomes(context, id).length).toBeGreaterThan(3);
  });
});

it('consulta só os eventos do harness pedido, dos mais novos aos mais antigos', () => {
  const context = setup('codex', ['collab-v1']);
  context.enable();
  context.adapter.syncProject(context.project);
  const query = (harness: 'codex' | 'antigravity') =>
    new QueryEventsUseCase(context.persistence.events).execute({
      projectId: context.project.id,
      harness,
      order: 'desc',
      limit: 5,
    });
  const times = query('codex').map(({ event }) => event.occurredAt);
  expect(times).toHaveLength(5);
  expect(times).toEqual([...times].sort().reverse());
  expect(query('antigravity')).toEqual([]);
});

describe('associação de caminhos', () => {
  it('compara com fronteira exata e sem diferenciar maiúsculas no Windows', () => {
    const windowsRoot = ['C:\\Users\\dev\\App'];
    expect(
      isPathWithinRoots('c:\\users\\dev\\app\\src', windowsRoot, 'win32'),
    ).toBe(true);
    expect(
      isPathWithinRoots('\\\\?\\C:\\Users\\dev\\App', windowsRoot, 'win32'),
    ).toBe(true);
    expect(
      isPathWithinRoots('C:\\Users\\dev\\App-2', windowsRoot, 'win32'),
    ).toBe(false);
    expect(isPathWithinRoots('/w/app/../app-2', ['/w/app'], 'linux')).toBe(
      false,
    );
  });
});

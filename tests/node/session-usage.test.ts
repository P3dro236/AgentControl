import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { AntigravityAdapter } from '../../src/adapters/harness/antigravity';
import { createClaudeCodeAdapter } from '../../src/adapters/harness/claude-code';
import { createCodexAdapter } from '../../src/adapters/harness/codex';
import {
  buildSessionUsage,
  type UsageRecord,
} from '../../src/core/domain/session-usage';
import { parseUsageOverviewFilter } from '../../src/core/domain/usage-overview';
import {
  DEFAULT_USAGE_SETTINGS,
  estimateCost,
  parseUsageSettings,
  type UsageSettings,
} from '../../src/core/domain/usage-settings';
import type { IngestEventInput } from '../../src/core/events';
import { GetSessionGraphUseCase } from '../../src/core/use-cases/get-session-graph';
import { GetUsageOverviewUseCase } from '../../src/core/use-cases/get-usage-overview';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import { saveUsageSettings } from '../../src/core/use-cases/manage-usage-settings';
import { ListSessionsUseCase } from '../../src/core/use-cases/query-events';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url));
const FIXTURE_ROOT = '/workspace/demo-app';
const CLAUDE = '67458d3d-1171-4af1-90ca-7c7e2d56a01f';
const CLAUDE_NESTED = 'ef27689f-a0b9-488a-b5e0-08dafcb6e0f0';
const THREAD = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-12-22T01:30:00.000Z';

type Harness = 'claude-code' | 'codex' | 'antigravity';
type Row = Record<string, unknown>;

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

/** No JSON, as barras dos caminhos do Windows vêm escapadas. */
function moveToProject(transcript: string, projectRoot: string): string {
  return transcript.replaceAll(
    FIXTURE_ROOT,
    JSON.stringify(projectRoot).slice(1, -1),
  );
}

function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

function setup(harness: Harness) {
  const sandbox = mkdtempSync(join(tmpdir(), 'ac-usage-'));
  cleanups.push(() => rmSync(sandbox, { recursive: true, force: true }));
  const projectRoot = join(sandbox, 'demo-app');
  const home = join(sandbox, 'home');
  const transcriptDir = {
    'claude-code': join(
      home,
      'projects',
      projectRoot.replace(/[^a-zA-Z0-9]/g, '-'),
    ),
    codex: join(home, 'sessions', '2026', '12', '22'),
    antigravity: join(home, 'antigravity', 'brain'),
  }[harness];
  mkdirSync(projectRoot);
  mkdirSync(transcriptDir, { recursive: true });
  const persistence = new SqlitePersistence(join(sandbox, 'test.sqlite'));
  persistence.migrate(ALL_MIGRATIONS);
  cleanups.push(() => persistence.close());
  const { project } = new RegisterProjectUseCase(
    persistence.projects,
    sha256Hex,
  ).execute({ name: 'demo', rootPath: projectRoot });
  const options = {
    persistence,
    ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
    now: () => new Date(NOW),
    // Uma máquina lenta não pode deixar parte da leitura para depois.
    syncTimeBudgetMs: 60_000,
  };
  const adapter = {
    'claude-code': () =>
      createClaudeCodeAdapter({ ...options, configDir: home }),
    codex: () => createCodexAdapter({ ...options, codexHome: home }),
    antigravity: () =>
      new AntigravityAdapter({
        ...options,
        dataDir: join(sandbox, 'data'),
        geminiHomeDir: home,
      }),
  }[harness]();
  adapter.applyConfiguration({
    project,
    detailProfile: 'detailed',
    enableDiagnosticRule: false,
    authorized: true,
  });
  let second = 0;
  return {
    persistence,
    project,
    projectRoot,
    transcriptDir,
    ingest: (events: readonly IngestEventInput[]) =>
      options.ingestEvents.execute(events),
    sync: () => adapter.syncProject(project),
    execSql: (sql: string) => {
      const db = new DatabaseSync(join(sandbox, 'test.sqlite'));
      db.exec(sql);
      db.close();
    },
    copyFixture: (name: string) => {
      cpSync(join(FIXTURES, harness, name), transcriptDir, {
        recursive: true,
      });
      for (const path of listFiles(transcriptDir)) {
        writeFileSync(
          path,
          moveToProject(readFileSync(path, 'utf8'), projectRoot),
        );
      }
    },
    append: (path: string, rows: readonly Row[]) =>
      appendFileSync(
        path,
        rows
          .map((row) => {
            second += 1;
            const timestamp = new Date(
              Date.parse('2026-12-22T01:00:00.000Z') + second * 1000,
            ).toISOString();
            return `${JSON.stringify({ timestamp, cwd: projectRoot, ...row })}\n`;
          })
          .join(''),
      ),
    records: () =>
      persistence.usage.listBySessions(
        project.id,
        persistence.sessions.listByProject(project.id).map(({ id }) => id),
      ),
    insights: (sessionId: string) =>
      new GetSessionGraphUseCase(persistence).execute({
        projectId: project.id,
        sessionId,
      })?.insights,
    saveSettings: (settings: Partial<UsageSettings>) =>
      saveUsageSettings(
        persistence.preferences,
        { ...DEFAULT_USAGE_SETTINGS, ...settings },
        NOW,
      ),
  };
}

type Context = ReturnType<typeof setup>;

function readRows(context: Context): readonly Row[] {
  return listFiles(context.transcriptDir)
    .filter((path) => path.endsWith('.jsonl'))
    .flatMap((path) =>
      readFileSync(path, 'utf8')
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line) as Row),
    );
}

function tokens(record: {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
}) {
  return [
    record.inputTokens,
    record.outputTokens,
    record.cacheReadTokens,
    record.cacheCreationTokens,
  ];
}

function claudeResponse(
  id: string,
  usage: Row,
  content: readonly Row[] = [{ type: 'text', text: 'ok' }],
  model = 'modelo-a',
): Row {
  return {
    type: 'assistant',
    uuid: `${id}-${JSON.stringify(content).length}`,
    message: { id, model, content, usage },
  };
}

describe('captura do consumo', () => {
  it.each(['foreground-subagent', 'nested-background'])(
    'claude-code %s: a soma bate com o transcript, uma vez por resposta',
    (fixture) => {
      const context = setup('claude-code');
      context.copyFixture(fixture);
      context.sync();
      const responses = new Map<string, number>();
      for (const row of readRows(context)) {
        const message = row.message as Row | undefined;
        const usage = message?.usage as Record<string, number> | undefined;
        if (row.type === 'assistant' && usage) {
          responses.set(
            String(message?.id),
            (usage.input_tokens ?? 0) +
              (usage.output_tokens ?? 0) +
              (usage.cache_read_input_tokens ?? 0) +
              (usage.cache_creation_input_tokens ?? 0),
          );
        }
      }
      const expected = [...responses.values()].reduce((a, b) => a + b, 0);
      expect(expected).toBeGreaterThan(0);
      const root = fixture === 'nested-background' ? CLAUDE_NESTED : CLAUDE;
      const usage = context.insights(root)?.usage;
      expect(usage?.total).toMatchObject({
        newTokens: expected,
        responseCount: responses.size,
        fidelity: 'native',
      });
      expect(usage?.agents.length).toBe(
        fixture === 'nested-background' ? 3 : 2,
      );
      expect(
        usage?.agents.reduce((sum, agent) => sum + agent.share, 0),
      ).toBeCloseTo(1);
    },
  );

  it('codex: a soma de cada thread bate com o total acumulado do rollout', () => {
    const context = setup('codex');
    context.copyFixture('collab-v1');
    context.sync();
    for (const path of listFiles(context.transcriptDir)) {
      const rows = readFileSync(path, 'utf8')
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line) as { payload: Row });
      const id = String(rows[0]?.payload.id);
      const last = rows
        .filter(({ payload }) => payload.type === 'token_count')
        .map(({ payload }) => payload.info as Record<string, Row> | null)
        .filter(Boolean)
        .at(-1);
      const total = context
        .records()
        .filter(({ sessionId }) => sessionId === id)
        .reduce(
          (sum, record) => sum + tokens(record).reduce((a, b) => a + b),
          0,
        );
      expect(total).toBe(last?.total_token_usage?.total_tokens);
      expect(total).toBeGreaterThan(0);
    }
  });

  it('antigravity: guarda entrada, saída e cache de cada resposta', () => {
    const context = setup('antigravity');
    const id = '11111111-1111-4111-8111-111111111111';
    const logs = join(context.transcriptDir, id, '.system_generated', 'logs');
    mkdirSync(logs, { recursive: true });
    const raw = moveToProject(
      readFileSync(
        join(FIXTURES, 'antigravity/real-session-anonymized.transcript.jsonl'),
        'utf8',
      ),
      context.projectRoot,
    );
    writeFileSync(join(logs, 'transcript.jsonl'), raw);
    context.sync();
    const expected = raw
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, number>)
      .filter((row) => row.input_tokens !== undefined)
      .map((row) => [
        row.input_tokens,
        row.output_tokens,
        row.cache_read_tokens,
        0,
      ]);
    expect(expected.length).toBeGreaterThan(3);
    expect(context.records().map(tokens)).toEqual(expected);
    expect(context.insights(id)?.usage?.topSteps[0]?.toolCalls.length).toBe(1);
  });

  it('codex: separa o cache da entrada e ignora registros repetidos e o histórico do pai', () => {
    const context = setup('codex');
    const count = (total: Row, last?: Row): Row => ({
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: {
          total_token_usage: total,
          ...(last ? { last_token_usage: last } : {}),
        },
      },
    });
    const usage = (input: number, cached: number, output: number) => ({
      input_tokens: input,
      cached_input_tokens: cached,
      output_tokens: output,
      total_tokens: input + output,
    });
    context.append(join(context.transcriptDir, `rollout-x-${THREAD}.jsonl`), [
      {
        type: 'session_meta',
        payload: { id: THREAD, cwd: context.projectRoot },
      },
      {
        type: 'session_meta',
        payload: { id: 'pai', cwd: context.projectRoot },
      },
      count(usage(1000, 0, 50), usage(1000, 0, 50)),
      {
        timestamp: '2026-12-22T01:10:00.000Z',
        type: 'event_msg',
        payload: { type: 'task_started', turn_id: 't1' },
      },
      { type: 'turn_context', payload: { model: 'modelo-x' } },
      count(usage(1500, 400, 70), usage(500, 400, 20)),
      count(usage(1500, 400, 70), usage(500, 400, 20)),
      count(usage(1800, 600, 80)),
      { type: 'event_msg', payload: { type: 'token_count', info: null } },
    ]);
    context.sync();
    expect(
      context
        .records()
        .map((record) => [...tokens(record), record.model, record.fidelity]),
    ).toEqual([
      [100, 20, 400, 0, 'modelo-x', 'native'],
      [100, 10, 200, 0, 'modelo-x', 'derived'],
    ]);
  });

  it('claude-code: fica com a maior contagem da resposta e ignora erros e linhas sem consumo', () => {
    const context = setup('claude-code');
    const path = join(context.transcriptDir, `${CLAUDE}.jsonl`);
    const usage = {
      input_tokens: 4,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 30,
    };
    context.append(path, [
      { type: 'user', uuid: 'u1', message: { content: 'Oi' } },
      claudeResponse('m1', { ...usage, output_tokens: 1 }),
      claudeResponse('m1', { ...usage, output_tokens: 25 }, [
        {
          type: 'tool_use',
          id: 't1',
          name: 'Read',
          input: { file_path: join(context.projectRoot, 'src', 'app.ts') },
        },
      ]),
    ]);
    context.sync();
    context.append(path, [
      claudeResponse('m1', { ...usage, output_tokens: 25 }, []),
      claudeResponse('m2', {}),
      claudeResponse(
        'm3',
        { input_tokens: 9, output_tokens: 9 },
        [],
        '<synthetic>',
      ),
    ]);
    context.sync();
    expect(context.records().map(tokens)).toEqual([[4, 25, 100, 30]]);
    const usageTotals = context.insights(CLAUDE)?.usage;
    expect(usageTotals?.topSteps[0]).toMatchObject({
      toolCalls: ['Read · src/app.ts'],
    });
    // O consumo não vira evento nem muda a contagem da sessão.
    const events = context.persistence.events.query({
      projectId: context.project.id,
      limit: 500,
    });
    expect(events.map(({ event }) => event.type)).not.toContain(
      'usage.reported',
    );
    expect(context.persistence.sessions.findById(CLAUDE)?.eventCount).toBe(
      events.length,
    );
  });

  it('sessão sem consumo informado fica sem dado, nunca com zero', () => {
    const context = setup('claude-code');
    context.append(join(context.transcriptDir, `${CLAUDE}.jsonl`), [
      { type: 'user', uuid: 'u1', message: { content: 'Oi' } },
      claudeResponse('m1', {}),
    ]);
    context.sync();
    expect(context.insights(CLAUDE)).toEqual({ loops: [] });
  });

  it('recupera o consumo de sessões capturadas antes da atualização', () => {
    const context = setup('claude-code');
    context.copyFixture('foreground-subagent');
    context.sync();
    const expected = context.records().map(tokens);
    const { persistence, project } = context;
    const countEvents = () =>
      persistence.events.query({ projectId: project.id, limit: 500 }).length;
    const eventCount = countEvents();
    // Estado da versão anterior: eventos e cursor antigo, sem consumo.
    const key = `claude-code:transcript:v3:${project.id}:${CLAUDE}`;
    const cursor = persistence.cursors.findByKey(key);
    if (!cursor) {
      throw new Error('O cursor deveria existir.');
    }
    context.execSql(
      'DELETE FROM usage_records; DELETE FROM ingestion_cursors;',
    );
    persistence.cursors.save({
      ...cursor,
      sourceKey: key.replace('v3', 'v2'),
    });
    expect(context.insights(CLAUDE)?.usage).toBeUndefined();
    context.sync();
    expect(context.records().map(tokens)).toEqual(expected);
    expect(countEvents()).toBe(eventCount);
  });

  it('excluir a sessão apaga o consumo dela', () => {
    const context = setup('claude-code');
    context.copyFixture('foreground-subagent');
    context.sync();
    context.persistence.history.deleteSessionWithEvents(
      context.project.id,
      CLAUDE,
    );
    expect(
      context.persistence.usage.listBySessions(context.project.id, [CLAUDE]),
    ).toEqual([]);
  });

  it('atribui o consumo a cada turno e o do subagente ao turno que o criou', () => {
    const context = setup('claude-code');
    const path = join(context.transcriptDir, `${CLAUDE}.jsonl`);
    const usage = { input_tokens: 10, output_tokens: 5 };
    context.append(path, [
      { type: 'user', uuid: 'u1', message: { content: 'Primeiro pedido' } },
      claudeResponse('m1', usage),
      { type: 'user', uuid: 'u2', message: { content: 'Segundo pedido' } },
      claudeResponse('m2', usage),
      claudeResponse('m3', usage),
    ]);
    context.sync();
    const child = (type: string, data: Row): IngestEventInput => ({
      nativeId: `filho:${type}`,
      source: { harness: 'claude-code', adapterVersion: '1' },
      projectId: context.project.id,
      sessionId: type === 'agent.delegated' ? CLAUDE : 'filho',
      // Criado no primeiro turno; trabalha até depois do segundo começar.
      occurredAt:
        type === 'agent.delegated'
          ? '2026-12-22T01:00:02.500Z'
          : '2026-12-22T01:00:09.000Z',
      type,
      data,
      fidelity: 'native',
    });
    context.ingest([
      child('agent.delegated', { toAgentId: 'filho', role: 'Revisor' }),
      child('session.started', {}),
      child('usage.reported', {
        inputTokens: 45,
        outputTokens: 10,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
      }),
    ]);
    const sessions = new ListSessionsUseCase(
      context.persistence.sessions,
      context.persistence.events,
    ).execute(context.project.id);
    expect(sessions).toHaveLength(2);
    const second = sessions.find(({ title }) => title === 'Segundo pedido');
    const usageOfTurn = context.insights(String(second?.id))?.usage;
    expect(usageOfTurn?.total.newTokens).toBe(30);
    // Aberto em um pedido, o painel não mostra o que é dos outros.
    expect(usageOfTurn?.turns).toEqual([]);
    expect(
      context
        .insights(CLAUDE)
        ?.usage?.turns.map(({ turnNumber, newTokens, share }) => [
          turnNumber,
          newTokens,
          Math.round(share * 100),
        ]),
    ).toEqual([
      [1, 70, 70],
      [2, 30, 30],
    ]);
    const first = sessions.find(({ title }) => title === 'Primeiro pedido');
    expect(
      context
        .insights(String(first?.id))
        ?.usage?.agents.map(({ label, newTokens }) => [label, newTokens]),
    ).toEqual([
      ['Revisor', 55],
      [undefined, 15],
    ]);
  });

  it('divide o consumo de um subagente reutilizado entre os pedidos que o usaram', () => {
    const context = setup('claude-code');
    const usage = { input_tokens: 10, output_tokens: 5 };
    context.append(join(context.transcriptDir, `${CLAUDE}.jsonl`), [
      { type: 'user', uuid: 'u1', message: { content: 'Primeiro pedido' } },
      claudeResponse('m1', usage),
      { type: 'user', uuid: 'u2', message: { content: 'Segundo pedido' } },
      claudeResponse('m2', usage),
    ]);
    context.sync();
    const event = (
      sessionId: string,
      occurredAt: string,
      type: string,
      data: Row,
    ): IngestEventInput => ({
      nativeId: `${sessionId}:${type}:${occurredAt}`,
      source: { harness: 'claude-code', adapterVersion: '1' },
      projectId: context.project.id,
      sessionId,
      occurredAt: `2026-12-22T01:00:${occurredAt}Z`,
      type,
      data,
      fidelity: 'native',
    });
    const spent = (occurredAt: string, outputTokens: number) =>
      event('filho', occurredAt, 'usage.reported', {
        inputTokens: 0,
        outputTokens,
        cacheReadTokens: 1000,
        cacheCreationTokens: 0,
      });
    context.ingest([
      event(CLAUDE, '02.200', 'agent.delegated', { toAgentId: 'filho' }),
      event('filho', '02.300', 'session.started', {}),
      spent('02.400', 40),
      // O segundo pedido já começou, mas isto ainda responde ao primeiro.
      spent('03.500', 7),
      event(CLAUDE, '04.500', 'agent.message.sent', {
        toAgentId: 'filho',
        direction: 'outbound',
        visibility: 'full',
        content: 'Mais uma coisa',
      }),
      spent('05.000', 300),
    ]);
    const sessions = new ListSessionsUseCase(
      context.persistence.sessions,
      context.persistence.events,
    ).execute(context.project.id);
    const childUsage = (title: string) => {
      const id = String(sessions.find((item) => item.title === title)?.id);
      const child = context
        .insights(id)
        ?.usage?.agents.find(({ agentId }) => agentId === 'filho');
      return [child?.newTokens, child?.cacheReadTokens];
    };
    expect(childUsage('Primeiro pedido')).toEqual([47, 2000]);
    expect(childUsage('Segundo pedido')).toEqual([300, 1000]);
  });
});

describe('consumo total por período', () => {
  function setupPeriod() {
    const context = setup('claude-code');
    const other = new RegisterProjectUseCase(
      context.persistence.projects,
      sha256Hex,
    ).execute({
      name: 'outro',
      rootPath: join(context.projectRoot, '..'),
    }).project;
    const event = (
      projectId: string,
      sessionId: string,
      day: string,
      type: string,
      data: Row,
    ): IngestEventInput => ({
      nativeId: `${sessionId}:${type}:${day}`,
      source: { harness: 'codex', adapterVersion: '1' },
      projectId,
      sessionId,
      // Meio-dia em UTC cai no mesmo dia em quase todo fuso.
      occurredAt: `${day}T12:00:00.000Z`,
      type,
      data,
      fidelity: 'native',
    });
    const spent = (
      projectId: string,
      sessionId: string,
      day: string,
      outputTokens: number,
    ) =>
      event(projectId, sessionId, day, 'usage.reported', {
        inputTokens: 0,
        outputTokens,
        cacheReadTokens: 5000,
        cacheCreationTokens: 0,
        model: 'modelo-a',
      });
    const { id } = context.project;
    context.ingest([
      event(id, 'mae', '2026-12-10', 'session.started', {}),
      event(id, 'mae', '2026-12-10', 'agent.delegated', { toAgentId: 'filho' }),
      event(id, 'filho', '2026-12-10', 'session.started', {}),
      event(other.id, 'solta', '2026-12-12', 'session.started', {}),
      spent(id, 'mae', '2026-12-10', 100),
      spent(id, 'filho', '2026-12-12', 50),
      spent(other.id, 'solta', '2026-12-12', 30),
    ]);
    const overview = new GetUsageOverviewUseCase(context.persistence);
    return { id, other, overview };
  }

  it('soma todas as sessões e junta cada subagente à conversa dele', () => {
    const { id, other, overview } = setupPeriod();
    const result = overview.execute({});
    expect(result.total).toMatchObject({
      newTokens: 180,
      cacheReadTokens: 15_000,
      responseCount: 3,
    });
    expect(result.days.map(({ day, newTokens }) => [day, newTokens])).toEqual([
      ['2026-12-10', 100],
      ['2026-12-12', 80],
    ]);
    expect(
      result.topSessions.map((session) => [session.id, session.newTokens]),
    ).toEqual([
      ['mae', 150],
      ['solta', 30],
    ]);
    expect(result.sessionCount).toBe(2);
    expect(
      result.projects.map((project) => [project.id, project.label]),
    ).toEqual([
      [id, 'demo'],
      [other.id, 'outro'],
    ]);
  });

  it('respeita o período, com as pontas incluídas, e o projeto', () => {
    const { id, overview } = setupPeriod();
    const spentIn = (filter: Parameters<typeof overview.execute>[0]) =>
      overview.execute(filter).total?.newTokens;
    expect(spentIn({ fromDay: '2026-12-10', toDay: '2026-12-10' })).toBe(100);
    expect(spentIn({ fromDay: '2026-12-11' })).toBe(80);
    expect(spentIn({ fromDay: '2026-12-11', projectId: id })).toBe(50);
    expect(overview.execute({ fromDay: '2026-12-13' })).toMatchObject({
      days: [],
      sessionCount: 0,
    });
    expect(spentIn({ fromDay: '2026-12-13' })).toBeUndefined();
  });

  it('recusa filtros fora do formato', () => {
    expect(parseUsageOverviewFilter({})).toEqual({});
    const day = '2026-12-10';
    expect(parseUsageOverviewFilter({ fromDay: day, toDay: day })).toEqual({
      fromDay: day,
      toDay: day,
    });
    const invalid: readonly unknown[] = [
      null,
      [],
      { projectId: '' },
      { projectId: 1 },
      { fromDay: '2026-02-31' },
      { fromDay: "2026-12-10' OR 1=1" },
      { fromDay: '2026-12-11', toDay: day },
    ];
    for (const value of invalid) {
      expect(parseUsageOverviewFilter(value)).toBeNull();
    }
  });
});

describe('custo estimado', () => {
  const price = {
    model: 'modelo-a',
    inputPerMillion: 2,
    outputPerMillion: 10,
    cacheReadPerMillion: 0.2,
  };
  const settings: UsageSettings = {
    ...DEFAULT_USAGE_SETTINGS,
    prices: [price],
  };
  const usage = {
    inputTokens: 1_000_000,
    outputTokens: 500_000,
    cacheReadTokens: 1_000_000,
    cacheCreationTokens: 0,
  };

  it('não traz nenhum preço e não estima sem um', () => {
    expect(DEFAULT_USAGE_SETTINGS.prices).toEqual([]);
    expect(
      estimateCost(usage, 'modelo-a', DEFAULT_USAGE_SETTINGS),
    ).toBeUndefined();
    expect(estimateCost(usage, 'modelo-b', settings)).toBeUndefined();
  });

  it('usa cada preço e avisa quando falta algum', () => {
    const cost = estimateCost(usage, 'modelo-a', settings);
    expect(cost?.amount).toBeCloseTo(7.2);
    expect(cost?.isPartial).toBe(false);
    expect(
      estimateCost({ ...usage, cacheCreationTokens: 1 }, 'modelo-a', settings)
        ?.isPartial,
    ).toBe(true);
  });

  it('marca o total como parcial se um dos modelos não tem preço', () => {
    const record = (rowSeq: number, model: string): UsageRecord => ({
      ...usage,
      rowSeq,
      model,
      harness: 'claude-code',
      sessionId: 's',
      occurredAt: NOW,
      fidelity: 'native',
    });
    const result = buildSessionUsage({
      rootAgentId: 's',
      agents: [{ id: 's' }, { id: 'filho' }],
      records: [record(1, 'modelo-a'), record(2, 'modelo-b')],
      settings,
    });
    expect(result?.total.cost?.isPartial).toBe(true);
    expect(result?.agentsWithoutData).toBe(1);
    expect(
      result?.models.map(({ model, cost }) => [model, Boolean(cost)]),
    ).toEqual([
      ['modelo-a', true],
      ['modelo-b', false],
    ]);
  });

  it('recusa preços e limites fora do formato', () => {
    expect(parseUsageSettings(settings)).toEqual(settings);
    const invalid: readonly unknown[] = [
      null,
      { ...settings, currency: 'XYZ' },
      { ...settings, prices: [{ ...price, inputPerMillion: -1 }] },
      { ...settings, prices: [{ ...price, inputPerMillion: Number.NaN }] },
      { ...settings, prices: [{ ...price, model: ' ' }] },
      { ...settings, prices: [price, price] },
      { ...settings, loops: { ...settings.loops, repeatedEdits: 1 } },
      { ...settings, loops: { ...settings.loops, windowMinutes: 2.5 } },
    ];
    for (const value of invalid) {
      expect(parseUsageSettings(value)).toBeNull();
    }
  });
});

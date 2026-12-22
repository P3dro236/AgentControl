import { execSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AntigravityAdapter,
  FINISHED_TURN_IDLE_MS,
} from '../../src/adapters/harness/antigravity/antigravity-adapter';
import { resolveAntigravityProjectPaths } from '../../src/adapters/harness/antigravity/hooks-configurator';
import { textReferencesProjectRoot } from '../../src/adapters/harness/antigravity/session-discovery';
import type { DetailProfile } from '../../src/core/domain/integration';
import type { ProjectRecord } from '../../src/core/domain/project';
import { CANONICAL_EVENT_TYPES } from '../../src/core/events';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import {
  RegisterProjectUseCase,
  RelocateProjectUseCase,
} from '../../src/core/use-cases/manage-projects';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const START_MS = Date.parse('2026-12-20T10:00:00.000Z');
const at = (seconds: number) =>
  new Date(START_MS + seconds * 1000).toISOString();

let root: string;
let dataDir: string;
let geminiHome: string;
let persistence: SqlitePersistence;
let clockMs: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ac-ag-live-'));
  dataDir = join(root, 'data');
  geminiHome = join(root, '.gemini');
  clockMs = START_MS + 60_000;
  persistence = new SqlitePersistence(':memory:');
  persistence.migrate(ALL_MIGRATIONS);
});

afterEach(() => {
  persistence.close();
  rmSync(root, { recursive: true, force: true });
});

function createAdapter(): AntigravityAdapter {
  return new AntigravityAdapter({
    persistence,
    ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
    dataDir,
    geminiHomeDir: geminiHome,
    now: () => new Date(clockMs),
  });
}

function registerProject(
  name: string,
  detailProfile: DetailProfile = 'diagnostic',
): ProjectRecord {
  const rootPath = join(root, name);
  mkdirSync(rootPath, { recursive: true });
  const { project } = new RegisterProjectUseCase(
    persistence.projects,
    sha256Hex,
  ).execute({ name, rootPath });
  persistence.integrations.save({
    projectId: project.id,
    harness: 'antigravity',
    enabled: true,
    detailProfile,
    enableDiagnosticRule: false,
    authorizedAt: at(0),
    updatedAt: at(0),
  });
  return project;
}

function transcriptPathOf(conversationId: string): string {
  return join(
    geminiHome,
    'antigravity',
    'brain',
    conversationId,
    '.system_generated',
    'logs',
    'transcript.jsonl',
  );
}

function writeTranscript(
  conversationId: string,
  records: readonly Record<string, unknown>[],
): string {
  const path = transcriptPathOf(conversationId);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    records.map((record) => `${JSON.stringify(record)}\n`).join(''),
  );
  return path;
}

function writeHookStream(
  project: ProjectRecord,
  payloads: readonly Record<string, unknown>[],
): string {
  const { streamFilePath } = resolveAntigravityProjectPaths(project, dataDir);
  mkdirSync(dirname(streamFilePath), { recursive: true });
  appendFileSync(
    streamFilePath,
    payloads
      .map(
        (payload, index) =>
          `${JSON.stringify({ capturedAt: at(index + 1), payload })}\n`,
      )
      .join(''),
  );
  return streamFilePath;
}

const userInput = (step: number, content: string) => ({
  step_index: step,
  source: 'USER_EXPLICIT',
  type: 'USER_INPUT',
  status: 'DONE',
  created_at: at(step),
  content,
});
const planner = (step: number, fields: Record<string, unknown>) => ({
  step_index: step,
  source: 'MODEL',
  type: 'PLANNER_RESPONSE',
  status: 'DONE',
  created_at: at(step),
  ...fields,
});
const result = (step: number, fields: Record<string, unknown>) => ({
  step_index: step,
  source: 'MODEL',
  type: 'GENERIC',
  status: 'DONE',
  created_at: at(step),
  ...fields,
});
const systemMessage = (step: number, sender: string, body: string) => ({
  step_index: step,
  source: 'SYSTEM',
  type: 'SYSTEM_MESSAGE',
  status: 'DONE',
  created_at: at(step),
  content: `<SYSTEM_MESSAGE>\n[Message] timestamp=${at(step)} sender=${sender} priority=MESSAGE_PRIORITY_HIGH content=${body}\n</SYSTEM_MESSAGE>`,
});

function eventsOf(project: ProjectRecord, sessionId?: string) {
  return persistence.events
    .query({
      projectId: project.id,
      ...(sessionId ? { sessionId } : {}),
      order: 'asc',
      limit: 500,
    })
    .map(({ event }) => event);
}

function toolEndings(project: ProjectRecord) {
  return eventsOf(project)
    .filter(
      ({ type }) =>
        type === CANONICAL_EVENT_TYPES.TOOL_COMPLETED ||
        type === CANONICAL_EVENT_TYPES.TOOL_FAILED,
    )
    .map(({ data }) => `${data.toolName}:${data.status}`);
}

describe('Antigravity: conteúdo capturado', () => {
  it('mostra a resposta em texto do agente, com ou sem ferramentas', () => {
    const project = registerProject('app');
    writeTranscript('conv', [
      userInput(0, `Trabalhe em ${project.rootPath}`),
      planner(1, {
        content: 'Vou ler.',
        tool_calls: [{ name: 'read_file', args: {} }],
      }),
      result(2, { content: 'Showing lines 1-2 of 2' }),
      planner(3, { content: 'Terminei.' }),
    ]);
    createAdapter().syncProject(project);

    const answers = eventsOf(project).filter(
      ({ type }) => type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
    );
    expect(answers.map(({ data }) => data.content)).toEqual([
      'Vou ler.',
      'Terminei.',
    ]);
  });

  it('registra falhas pelo status e não cria evento de arquivo para edição que falhou', () => {
    const project = registerProject('app');
    writeTranscript('conv', [
      userInput(0, `Trabalhe em ${project.rootPath}`),
      planner(1, {
        tool_calls: [{ name: 'edit_file', args: { Path: 'a.ts' } }],
      }),
      result(2, { status: 'ERROR', content: '', error: 'trecho não achado' }),
      planner(3, { tool_calls: [{ name: 'read_file', args: {} }] }),
      result(4, { status: 'CANCELED', content: 'cancelado' }),
    ]);
    createAdapter().syncProject(project);

    expect(toolEndings(project)).toEqual([
      'edit_file:failed',
      'read_file:failed',
    ]);
    const events = eventsOf(project);
    expect(events.some(({ type }) => type.startsWith('file.'))).toBe(false);
    expect(
      events.find(({ type }) => type === CANONICAL_EVENT_TYPES.TOOL_FAILED)
        ?.data.output,
    ).toBe('trecho não achado');
  });

  it('liga cada resultado paralelo à sua chamada pelo número do passo', () => {
    const project = registerProject('app');
    writeTranscript('conv', [
      userInput(0, `Trabalhe em ${project.rootPath}`),
      planner(1, {
        tool_calls: [
          { name: 'update_focus', args: {} },
          { name: 'read_file', args: {} },
          { name: 'run_command', args: {} },
        ],
      }),
      result(2, { content: 'OK' }),
      result(3, { content: 'Showing lines 1-2 of 2' }),
      result(4, { content: 'Command exited with code 1.', exit_code: 1 }),
    ]);
    createAdapter().syncProject(project);
    expect(toolEndings(project).sort()).toEqual([
      'read_file:succeeded',
      'run_command:failed',
      'update_focus:succeeded',
    ]);
  });

  it('mantém o comando em segundo plano aberto até o aviso de término', () => {
    const project = registerProject('app');
    const taskId = '11111111-1111-4111-8111-111111111111/task-4';
    const path = writeTranscript('conv', [
      userInput(0, `Trabalhe em ${project.rootPath}`),
      planner(1, { tool_calls: [{ name: 'run_command', args: {} }] }),
      result(2, {
        status: 'RUNNING',
        content: `Tool is running as a background task with task id: ${taskId}\nTask Description: build`,
      }),
    ]);
    createAdapter().syncProject(project);
    expect(toolEndings(project)).toEqual([]);

    appendFileSync(
      path,
      `${JSON.stringify(
        systemMessage(
          3,
          taskId,
          `Task id "${taskId}" finished with result:\nCommand exited with code 2.`,
        ),
      )}\n`,
    );
    // Outro adaptador: o vínculo precisa sobreviver ao fechamento do aplicativo.
    createAdapter().syncProject(project);
    expect(toolEndings(project)).toEqual(['run_command:failed']);
    expect(
      eventsOf(project).find(
        ({ type }) => type === CANONICAL_EVENT_TYPES.TOOL_FAILED,
      )?.data.exitCode,
    ).toBe(2);
  });

  it('considera observada desde o início a sessão que começa com mensagem do sistema', () => {
    const project = registerProject('app');
    writeTranscript('conv', [
      systemMessage(0, 'system', `Pasta ${project.rootPath}`),
      planner(1, { content: 'Pronto.' }),
    ]);
    createAdapter().syncProject(project);
    expect(persistence.sessions.findById('conv')?.observedLate).toBe(false);
  });

  it('encerra como falha a conversa que parou em um erro do modelo', () => {
    const project = registerProject('app');
    const path = writeTranscript('conv', [
      userInput(0, `Trabalhe em ${project.rootPath}`),
      planner(1, { status: 'ERROR', error: 'limite atingido' }),
    ]);
    utimesSync(path, new Date(START_MS + 1000), new Date(START_MS + 1000));
    clockMs = START_MS + FINISHED_TURN_IDLE_MS + 5_000;
    createAdapter().syncProject(project);
    expect(persistence.sessions.findById('conv')?.status).toBe('failed');
  });

  it('não perde registros novos quando o arquivo é refeito com os mesmos números de passo', () => {
    const project = registerProject('app');
    const adapter = createAdapter();
    const first = userInput(0, `Trabalhe em ${project.rootPath}`);
    writeTranscript('conv', [
      first,
      planner(1, { content: 'Resposta antiga, bem mais longa que a nova.' }),
    ]);
    adapter.syncProject(project);
    writeTranscript('conv', [
      first,
      { ...planner(1, { content: 'Nova.' }), created_at: at(30) },
    ]);
    adapter.syncProject(project);
    adapter.syncProject(project);
    expect(
      eventsOf(project)
        .filter(({ type }) => type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT)
        .map(({ data }) => data.content),
    ).toEqual(['Resposta antiga, bem mais longa que a nova.', 'Nova.']);
  });
});

describe('Antigravity: releitura', () => {
  const answersOf = (project: ProjectRecord) =>
    eventsOf(project)
      .filter(({ type }) => type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT)
      .map(({ data }) => data.content);

  it('mantém o marco da reescrita após encerrar a sessão e reabrir o aplicativo', () => {
    const project = registerProject('app');
    const first = userInput(0, `Trabalhe em ${project.rootPath}`);
    writeTranscript('conv', [
      first,
      ...Array.from({ length: 6 }, (_, index) =>
        planner(index + 1, { content: `Resposta antiga e longa ${index}` }),
      ),
    ]);
    createAdapter().syncProject(project);
    // Um hook posterior aos registros reescritos não pode virar o marco.
    writeHookStream(project, [
      ...Array.from({ length: 40 }, () => ({ hookEventName: 'Ignorado' })),
      { hookEventName: 'Stop', conversationId: 'conv', fullyIdle: true },
    ]);
    createAdapter().syncProject(project);
    const path = writeTranscript('conv', [
      first,
      { ...planner(1, { content: 'Nova 1' }), created_at: at(30) },
    ]);
    createAdapter().syncProject(project);
    clockMs += 60 * 60_000;
    createAdapter().syncProject(project);
    appendFileSync(
      path,
      `${JSON.stringify({ ...planner(2, { content: 'Nova 2' }), created_at: at(45) })}\n`,
    );
    createAdapter().syncProject(project);
    expect(answersOf(project).slice(-2)).toEqual(['Nova 1', 'Nova 2']);
  });

  it('não traz de volta uma sessão excluída antes da troca de versão do cursor', () => {
    const project = registerProject('app');
    const path = writeTranscript('conv', [
      userInput(0, `Trabalhe em ${project.rootPath}`),
      planner(1, { content: 'Terminei.' }),
    ]);
    const { size } = statSync(path);
    // Estado deixado pela versão anterior após a exclusão: cursor antigo e nenhuma sessão.
    persistence.cursors.save({
      sourceKey: `antigravity:transcript:${project.id}:conv`,
      projectId: project.id,
      sourcePath: path,
      byteOffset: size,
      lineNumber: 2,
      fileSize: size,
      updatedAt: at(1),
    });
    createAdapter().syncProject(project);
    expect(eventsOf(project)).toEqual([]);
    expect(persistence.sessions.findById('conv')).toBeNull();
  });

  it('não duplica nada ao reler um transcript já capturado', () => {
    const project = registerProject('app');
    writeTranscript('conv', [
      userInput(0, `Trabalhe em ${project.rootPath}`),
      planner(1, {
        content: 'Vou ler.',
        tool_calls: [{ name: 'read_file', args: {} }],
      }),
      result(2, { content: 'Showing lines 1-2 of 2' }),
      planner(3, { content: 'Terminei.' }),
    ]);
    createAdapter().syncProject(project);
    const before = eventsOf(project).length;
    const cursor = persistence.cursors.findByKey(
      `antigravity:transcript:v2:${project.id}:conv`,
    );
    if (!cursor) {
      throw new Error('O cursor deveria existir.');
    }
    // Mesmo efeito de trocar a versão do cursor: a leitura recomeça do zero.
    persistence.cursors.save({
      ...cursor,
      byteOffset: 0,
      lineNumber: 0,
      fileSize: 0,
    });
    const summary = createAdapter().syncProject(project);
    expect(summary.duplicatesSkipped).toBeGreaterThan(0);
    expect(eventsOf(project)).toHaveLength(before);
  });
});

describe('Antigravity: projeto de cada conversa', () => {
  function writeWorkspaces(entries: Readonly<Record<string, string>>): void {
    const productDir = join(geminiHome, 'antigravity');
    mkdirSync(productDir, { recursive: true });
    const database = new DatabaseSync(
      join(productDir, 'conversation_summaries.db'),
    );
    database.exec(
      'CREATE TABLE conversation_summaries (conversation_id TEXT, workspace_uris TEXT);',
    );
    const insert = database.prepare(
      'INSERT INTO conversation_summaries VALUES (?, ?);',
    );
    for (const [id, folder] of Object.entries(entries)) {
      insert.run(id, JSON.stringify([pathToFileURL(folder).href]));
    }
    database.close();
  }

  it('usa a pasta registrada pelo Antigravity em vez da citação no texto', () => {
    const app = registerProject('app');
    const other = registerProject('other');
    writeTranscript('conv-app', [
      userInput(0, `Compare com ${other.rootPath}`),
    ]);
    writeTranscript('conv-silent', [userInput(0, 'Oi')]);
    writeWorkspaces({
      'conv-app': app.rootPath,
      'conv-silent': app.rootPath,
    });
    const adapter = createAdapter();
    expect(adapter.syncProject(other).sessionsDiscovered).toBe(0);
    expect(adapter.syncProject(app).sessionsDiscovered).toBe(2);
    expect(
      existsSync(
        join(geminiHome, 'antigravity', 'conversation_summaries.db-shm'),
      ),
    ).toBe(false);
  });

  it('entrega a conversa ao projeto aninhado mais específico', () => {
    const outer = registerProject('mono');
    const inner = registerProject(join('mono', 'web'));
    writeTranscript('conv', [userInput(0, 'Oi')]);
    writeWorkspaces({ conv: inner.rootPath });
    const adapter = createAdapter();
    expect(adapter.syncProject(outer).sessionsDiscovered).toBe(0);
    expect(adapter.syncProject(inner).sessionsDiscovered).toBe(1);
  });

  it('continua encontrando conversas da pasta anterior do projeto', () => {
    const project = registerProject('app');
    writeTranscript('conv', [userInput(0, `Veja ${project.rootPath}`)]);
    const moved = join(root, 'moved');
    mkdirSync(moved);
    const relocated = new RelocateProjectUseCase(persistence).execute({
      projectId: project.id,
      rootPath: moved,
    });
    expect(relocated.kind).toBe('relocated');
    if (relocated.kind === 'relocated') {
      expect(
        createAdapter().syncProject(relocated.project).sessionsDiscovered,
      ).toBe(1);
    }
  });

  it('acha conversas antigas do projeto mesmo com 60 mais recentes de outros', () => {
    const project = registerProject('app');
    const old = writeTranscript('conv-old', [
      userInput(0, `Veja ${project.rootPath}`),
    ]);
    utimesSync(old, new Date(START_MS - 9e6), new Date(START_MS - 9e6));
    for (let index = 0; index < 60; index += 1) {
      writeTranscript(`conv-${index}`, [userInput(0, 'Outro projeto')]);
    }
    expect(createAdapter().syncProject(project).sessionsDiscovered).toBe(1);
  });

  it('não confunde "App" com "App 2" e aceita pontuação depois da pasta', () => {
    const mentions = (text: string) =>
      textReferencesProjectRoot(text, 'C:\\work\\App', 'win32');
    expect(mentions('abra C:\\work\\App 2\\src\\a.ts')).toBe(false);
    expect(mentions('abra C:\\work\\App e rode os testes')).toBe(true);
    expect(mentions('pastas (C:\\work\\App), C:\\x')).toBe(true);
    expect(mentions('abra C:\\work\\App.')).toBe(true);
    expect(mentions('abra C:\\work\\App.old')).toBe(false);
  });

  it('não lê nada sem integração ativa', () => {
    const project = registerProject('app');
    writeTranscript('conv', [userInput(0, `Veja ${project.rootPath}`)]);
    persistence.integrations.deleteByProjectAndHarness(
      project.id,
      'antigravity',
    );
    expect(createAdapter().syncProject(project).eventsAccepted).toBe(0);
  });
});

describe('Antigravity: hooks', () => {
  it('usa as ferramentas do transcript mesmo com hooks ativados no meio da sessão', () => {
    const project = registerProject('app');
    const path = writeTranscript('conv', [
      userInput(0, 'Oi'),
      planner(1, { tool_calls: [{ name: 'read_file', args: {} }] }),
      result(2, { content: 'Showing lines 1-2 of 2' }),
      planner(3, { tool_calls: [{ name: 'run_command', args: {} }] }),
      result(4, { content: 'Command exited with code 1.', exit_code: 1 }),
    ]);
    const hook = (hookEventName: string) => ({
      hookEventName,
      conversationId: 'conv',
      // O Antigravity informa o transcript completo, não o acompanhado.
      transcriptPath: path.replace('transcript.jsonl', 'transcript_full.jsonl'),
      toolCall: { id: 'call-1', name: 'run_command' },
    });
    writeHookStream(project, [
      { hookEventName: 'SessionStart', conversationId: 'conv' },
      hook('PreToolUse'),
      hook('PostToolUse'),
    ]);
    createAdapter().syncProject(project);
    expect(toolEndings(project)).toEqual([
      'read_file:succeeded',
      'run_command:failed',
    ]);
  });

  it('usa as ferramentas dos hooks quando não há transcript', () => {
    const project = registerProject('app');
    writeHookStream(project, [
      {
        hookEventName: 'PostToolUse',
        conversationId: 'conv',
        toolCall: { id: 'call-1', name: 'run_command' },
      },
    ]);
    createAdapter().syncProject(project);
    expect(toolEndings(project)).toEqual(['run_command:succeeded']);
  });

  it('troca o stream grande sem perder o que chega durante a troca', () => {
    const project = registerProject('app');
    const post = (id: string, pad = '') => ({
      hookEventName: 'PostToolUse',
      conversationId: 'conv',
      toolCall: { id, name: 'run_command' },
      pad,
    });
    const path = writeHookStream(project, [
      ...Array.from({ length: 9 }, (_, index) =>
        post(`big-${index}`, 'x'.repeat(1024 * 1024)),
      ),
    ]);
    const adapter = createAdapter();
    while (adapter.syncProject(project).hasPendingData) {
      // Continua até esvaziar o stream.
    }
    expect(existsSync(path)).toBe(false);
    const rotatedPath = `${path}.rotated`;
    appendFileSync(
      rotatedPath,
      `${JSON.stringify({ capturedAt: at(50), payload: post('late') })}\n`,
    );
    writeHookStream(project, [post('fresh')]);
    adapter.syncProject(project);
    expect(existsSync(rotatedPath)).toBe(false);
    adapter.syncProject(project);
    expect(toolEndings(project)).toHaveLength(11);
    expect(statSync(path).size).toBeLessThan(1024);
  });

  it('atualiza o coletor de uma versão antiga e aceita pasta com caracteres especiais', () => {
    dataDir = join(root, "d'ata & co^m;(1) 50%");
    const project = registerProject('app');
    const adapter = createAdapter();
    adapter.applyConfiguration({
      project,
      detailProfile: 'detailed',
      enableDiagnosticRule: false,
      authorized: true,
    });
    const { collectorScriptPath, hooksJsonPath, streamFilePath } =
      resolveAntigravityProjectPaths(project, dataDir);
    const current = readFileSync(collectorScriptPath, 'utf8');
    writeFileSync(collectorScriptPath, '// versão antiga\n');
    createAdapter().syncProject(project);
    expect(readFileSync(collectorScriptPath, 'utf8')).toBe(current);

    const hooks = JSON.parse(readFileSync(hooksJsonPath, 'utf8'));
    execSync(hooks['agent-control-observer'].Stop[0].command, {
      input: JSON.stringify({ hookEventName: 'Stop', conversationId: 'c' }),
    });
    expect(readFileSync(streamFilePath, 'utf8')).toContain('"Stop"');
  });

  it('remove tudo o que criou e devolve o arquivo original do usuário', () => {
    const configure = (project: ProjectRecord) => {
      const adapter = createAdapter();
      adapter.applyConfiguration({
        project,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: true,
        authorized: true,
      });
      adapter.uninstall(project);
    };
    const clean = registerProject('clean');
    configure(clean);
    expect(existsSync(join(clean.rootPath, '.agents'))).toBe(false);

    const custom = registerProject('custom');
    const agentsDir = join(custom.rootPath, '.agents');
    mkdirSync(agentsDir);
    const original = `${JSON.stringify({ lint: { enabled: true } }, null, 2)}\n`;
    writeFileSync(join(agentsDir, 'hooks.json'), original);
    configure(custom);
    expect(readFileSync(join(agentsDir, 'hooks.json'), 'utf8')).toBe(original);
    expect(existsSync(join(agentsDir, 'hooks.json.bak'))).toBe(false);
  });

  it('remove a integração mesmo com arquivo ilegível na pasta anterior', () => {
    const project = registerProject('app');
    const oldRoot = join(root, 'old');
    mkdirSync(join(oldRoot, '.agents'), { recursive: true });
    const oldHooks = join(oldRoot, '.agents', 'hooks.json');
    writeFileSync(oldHooks, '{ inválido');
    const relocated = { ...project, previousRootPaths: [oldRoot] };
    const adapter = createAdapter();
    adapter.applyConfiguration({
      project: relocated,
      detailProfile: 'detailed',
      enableDiagnosticRule: false,
      authorized: true,
    });
    adapter.uninstall(relocated);
    expect(readFileSync(oldHooks, 'utf8')).toBe('{ inválido');
    expect(
      persistence.integrations.findByProjectAndHarness(
        project.id,
        'antigravity',
      ),
    ).toBeNull();
  });

  it('leva os hooks para a nova pasta e não recria uma pasta ausente', () => {
    const project = registerProject('app');
    const adapter = createAdapter();
    const configuration = {
      detailProfile: 'detailed',
      enableDiagnosticRule: false,
      authorized: true,
    } as const;
    adapter.applyConfiguration({ project, ...configuration });
    const moved = join(root, 'copy');
    mkdirSync(moved);
    const relocated = new RelocateProjectUseCase(persistence).execute({
      projectId: project.id,
      rootPath: moved,
    });
    if (relocated.kind !== 'relocated') {
      throw new Error('O projeto deveria ter mudado de pasta.');
    }
    adapter.handleProjectRelocated(relocated.project);
    expect(existsSync(join(moved, '.agents', 'hooks.json'))).toBe(true);
    expect(existsSync(join(project.rootPath, '.agents'))).toBe(false);

    const missing = { ...project, rootPath: join(root, 'missing') };
    expect(() =>
      adapter.applyConfiguration({ project: missing, ...configuration }),
    ).toThrow(/não foi encontrada/);
    expect(existsSync(missing.rootPath)).toBe(false);
  });
});

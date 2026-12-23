import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createTranscriptCorrelationState,
  isTrustedTranscriptPath,
  parseAntigravityTranscriptRecord,
  textReferencesProjectRoot,
} from '../../src/adapters/harness/antigravity';
import {
  ABANDONED_SESSION_IDLE_MS,
  AntigravityAdapter,
  FINISHED_TURN_IDLE_MS,
} from '../../src/adapters/harness/antigravity/antigravity-adapter';
import {
  buildCollectorScriptContent,
  buildDiagnosticRuleContent,
} from '../../src/adapters/harness/antigravity/collector-template';
import { parseAntigravityHookRecord } from '../../src/adapters/harness/antigravity/hook-parser';
import type { ProjectRecord } from '../../src/core/domain/project';
import {
  CANONICAL_EVENT_TYPES,
  validateIngestEventInput,
} from '../../src/core/events';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const FIXTURES_DIR = resolve(process.cwd(), 'tests/fixtures/antigravity');
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function authorizeCapture(
  persistence: SqlitePersistence,
  project: ProjectRecord,
): void {
  persistence.integrations.save({
    projectId: project.id,
    harness: 'antigravity',
    enabled: true,
    detailProfile: 'essential',
    enableDiagnosticRule: false,
    authorizedAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('AntigravityAdapter (E2E e contrato)', () => {
  it('respeita fronteira exata de caminho ao associar transcripts a projetos', () => {
    expect(
      textReferencesProjectRoot(
        'Reading "/workspace/demo-app/src/index.ts"',
        '/workspace/demo-app',
        'linux',
      ),
    ).toBe(true);
    expect(
      textReferencesProjectRoot(
        'Reading "/workspace/demo-app-2/src/index.ts"',
        '/workspace/demo-app',
        'linux',
      ),
    ).toBe(false);
    expect(
      textReferencesProjectRoot(
        '{"Path":"\\"C:\\\\Users\\\\dev\\\\App\\\\README.md\\""}',
        'C:\\Users\\dev\\App',
        'win32',
      ),
    ).toBe(true);
    expect(
      textReferencesProjectRoot(
        '{"Path":"\\"C:\\\\Users\\\\dev\\\\AppOther\\\\README.md\\""}',
        'C:\\Users\\dev\\App',
        'win32',
      ),
    ).toBe(false);
  });

  it('ingere fixture real anonimizada com os tokens fora dos eventos e diferencia perfis', () => {
    const root = makeTempDir('ac-ag-e2e-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'demo-app');
    mkdirSync(projectDir, { recursive: true });

    const convId = '11111111-1111-4111-8111-111111111111';
    const transcriptDir = join(
      geminiHome,
      'antigravity',
      'brain',
      convId,
      '.system_generated',
      'logs',
    );
    mkdirSync(transcriptDir, { recursive: true });

    const rawFixture = readFileSync(
      join(FIXTURES_DIR, 'real-session-anonymized.transcript.jsonl'),
      'utf8',
    ).replaceAll('/workspace/demo-app', projectDir.replace(/\\/g, '/'));
    writeFileSync(join(transcriptDir, 'transcript.jsonl'), rawFixture, 'utf8');

    const persistence = new SqlitePersistence(join(dataDir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'demo-app', rootPath: projectDir });
      authorizeCapture(persistence, project);

      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
      });

      expect(adapter.detect().detected).toBe(true);

      // Perfil Essencial: nao grava payloads.
      adapter.applyConfiguration({
        project,
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        authorized: true,
      });

      const firstSync = adapter.syncProject(project);
      expect(firstSync.sessionsDiscovered).toBe(1);
      expect(firstSync.eventsAccepted).toBeGreaterThan(10);

      // Re-sync sem novas linhas nao gera duplicatas.
      const secondSync = adapter.syncProject(project);
      expect(secondSync.eventsAccepted).toBe(0);

      const events = persistence.events.query({ projectId: project.id });
      const types = new Set(events.map((e) => e.event.type));
      expect(types.has(CANONICAL_EVENT_TYPES.SESSION_STARTED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.AGENT_DELEGATED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.AGENT_STARTED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED)).toBe(
        true,
      );
      expect(types.has(CANONICAL_EVENT_TYPES.TOOL_STARTED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.TOOL_COMPLETED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.TOOL_FAILED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.PHASE_CHANGED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.FILE_CREATED)).toBe(true);
      expect(types.has(CANONICAL_EVENT_TYPES.FILE_MODIFIED)).toBe(true);

      // O consumo fica em tabela propria, nunca nos eventos.
      for (const { event } of events) {
        expect(event.data).not.toHaveProperty('input_tokens');
        expect(event.data).not.toHaveProperty('output_tokens');
        expect(event.data).not.toHaveProperty('cache_read_tokens');
        if (event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT) {
          expect(event.data.visibility).toBe('metadata-only');
          expect(event.data.content).toBeUndefined();
        }
        if (event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED) {
          expect(event.data.input).toBeUndefined();
        }
      }

      // Sessao tardia deve ser marcada observedLate = true.
      const lateConvId = '55555555-5555-4555-8555-555555555555';
      const lateDir = join(
        geminiHome,
        'antigravity',
        'brain',
        lateConvId,
        '.system_generated',
        'logs',
      );
      mkdirSync(lateDir, { recursive: true });
      const lateFixture = readFileSync(
        join(FIXTURES_DIR, 'late-session-anonymized.transcript.jsonl'),
        'utf8',
      ).replaceAll('/workspace/demo-app', projectDir.replace(/\\/g, '/'));
      writeFileSync(join(lateDir, 'transcript.jsonl'), lateFixture, 'utf8');

      adapter.syncProject(project);
      expect(persistence.sessions.findById(lateConvId)?.observedLate).toBe(
        true,
      );
    } finally {
      persistence.close();
    }
  });

  it('executa script coletor real gerado via node e exige autorizacao, backup e uninstall limpo', () => {
    const root = makeTempDir('ac-ag-hooks-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    mkdirSync(join(projectDir, '.agents'), { recursive: true });

    const hooksJsonPath = join(projectDir, '.agents', 'hooks.json');
    const originalHooks = {
      'user-custom-lint': {
        enabled: true,
        Stop: [{ type: 'command', command: 'echo ok' }],
      },
    };
    writeFileSync(
      hooksJsonPath,
      JSON.stringify(originalHooks, null, 2),
      'utf8',
    );

    const persistence = new SqlitePersistence(join(dataDir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);

      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
        dataDir,
        geminiHomeDir: geminiHome,
      });

      // Preview nao escreve nem cria backup.
      const preview = adapter.previewConfiguration({
        project,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: true,
      });
      expect(preview.mayIncreaseTokens).toBe(true);
      expect(preview.tokenWarning).toContain('20.000');
      expect(existsSync(`${hooksJsonPath}.bak`)).toBe(false);

      // Sem authorized: true deve falhar.
      expect(() =>
        adapter.applyConfiguration({
          project,
          detailProfile: 'detailed',
          enableDiagnosticRule: false,
          authorized: false,
        }),
      ).toThrow();

      // Aplica com autorizacao.
      adapter.applyConfiguration({
        project,
        detailProfile: 'detailed',
        enableDiagnosticRule: false,
        authorized: true,
      });
      expect(existsSync(`${hooksJsonPath}.bak`)).toBe(true);

      const merged = JSON.parse(readFileSync(hooksJsonPath, 'utf8')) as Record<
        string,
        unknown
      >;
      expect(merged).toHaveProperty('user-custom-lint');
      expect(merged).toHaveProperty('agent-control-observer');

      // Executa o script coletor real com todos os payloads da fixture de hooks.
      const collectorPath = join(
        dataDir,
        'hooks',
        `antigravity-collector-${project.id}.mjs`,
      );
      const hookLines = readFileSync(
        join(FIXTURES_DIR, 'real-hooks-anonymized.jsonl'),
        'utf8',
      )
        .trim()
        .split('\n');

      for (const line of hookLines) {
        const parsed = JSON.parse(line) as { hookEventName: string };
        const stdout = execFileSync(process.execPath, [collectorPath], {
          input: line,
          encoding: 'utf8',
        }).trim();
        if (parsed.hookEventName === 'Stop') {
          expect(stdout).toBe('{"decision":"allow"}');
        } else {
          expect(stdout).toBe('{}');
        }
      }

      const syncRes = adapter.syncProject(project);
      expect(syncRes.eventsAccepted).toBe(6);
      expect(
        persistence.sessions.findById('33333333-3333-4333-8333-333333333333')
          ?.status,
      ).toBe('completed');
      expect(
        persistence.sessions.findById('44444444-4444-4444-8444-444444444444')
          ?.status,
      ).toBe('failed');

      // Uninstall preserva o hook do usuario e remove agent-control-observer.
      adapter.uninstall(project);
      const afterUninstall = JSON.parse(
        readFileSync(hooksJsonPath, 'utf8'),
      ) as Record<string, unknown>;
      expect(afterUninstall).toHaveProperty('user-custom-lint');
      expect(afterUninstall).not.toHaveProperty('agent-control-observer');
      expect(existsSync(collectorPath)).toBe(false);
    } finally {
      persistence.close();
    }
  });

  it('bloqueia configuracao quando .agents/hooks.json e symlink (quando SO permite criar symlink)', () => {
    const root = makeTempDir('ac-ag-sym-');
    const dataDir = join(root, 'data');
    const projectDir = join(root, 'repo');
    const outsideFile = join(root, 'outside.json');
    mkdirSync(join(projectDir, '.agents'), { recursive: true });
    writeFileSync(outsideFile, '{}', 'utf8');

    const linkPath = join(projectDir, '.agents', 'hooks.json');
    try {
      symlinkSync(outsideFile, linkPath);
    } catch {
      // No Windows sem Developer Mode, symlink pode exigir privilegio; ignora apenas criacao no teste.
      return;
    }

    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
        dataDir,
        geminiHomeDir: join(root, '.gemini'),
      });
      expect(() =>
        adapter.applyConfiguration({
          project,
          detailProfile: 'essential',
          enableDiagnosticRule: false,
          authorized: true,
        }),
      ).toThrow(/link simbólico/i);
    } finally {
      persistence.close();
    }
  });

  it('restringe transcriptPath vindo de hooks aos diretorios brain do Antigravity', () => {
    expect(
      isTrustedTranscriptPath(
        '/home/dev/.gemini/antigravity/brain/conv-123/.system_generated/logs/transcript.jsonl',
        '/home/dev/.gemini',
        'linux',
      ),
    ).toBe(true);
    expect(
      isTrustedTranscriptPath(
        'C:\\dev\\.gemini\\antigravity-ide\\brain\\abc_1\\.system_generated\\logs\\transcript.jsonl',
        'C:\\dev\\.gemini',
        'win32',
      ),
    ).toBe(true);
    expect(
      isTrustedTranscriptPath('/etc/passwd', '/home/dev/.gemini', 'linux'),
    ).toBe(false);
    expect(
      isTrustedTranscriptPath(
        '/home/dev/.gemini/antigravity/brain/../../other/transcript.jsonl',
        '/home/dev/.gemini',
        'linux',
      ),
    ).toBe(false);
    expect(
      isTrustedTranscriptPath(
        '/home/dev/.gemini/antigravity/brain/conv-123/notes.md',
        '/home/dev/.gemini',
        'linux',
      ),
    ).toBe(false);

    const root = makeTempDir('ac-ag-trust-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    const secretFile = join(root, 'secret.jsonl');
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(geminiHome, { recursive: true });
    writeFileSync(
      secretFile,
      '{"role":"user","step_idx":1,"content":"SHOULD_NOT_BE_READ"}\n',
      'utf8',
    );

    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);

      const streamDir = join(dataDir, 'streams', project.id);
      mkdirSync(streamDir, { recursive: true });
      writeFileSync(
        join(streamDir, 'antigravity-hooks.jsonl'),
        `${JSON.stringify({
          capturedAt: '2026-12-18T02:00:00.000Z',
          payload: {
            hookEventName: 'SessionStart',
            conversationId: 'conv-hook-1',
            transcriptPath: secretFile,
          },
        })}\n`,
        'utf8',
      );

      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
        dataDir,
        geminiHomeDir: geminiHome,
      });

      const summary = adapter.syncProject(project);
      expect(summary.sessionsDiscovered).toBe(0);
      expect(summary.sourcesRead).toBe(1);
    } finally {
      persistence.close();
    }
  });

  it('evita duplicar tool.* no modo hibrido hooks+transcript mantendo enriquecimento do transcript', () => {
    const root = makeTempDir('ac-ag-hybrid-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    const convId = 'conv-hybrid-1';
    const logsDir = join(
      geminiHome,
      'antigravity',
      'brain',
      convId,
      '.system_generated',
      'logs',
    );
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(logsDir, { recursive: true });

    const transcriptPath = join(logsDir, 'transcript.jsonl');
    writeFileSync(
      transcriptPath,
      `${[
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: '2026-12-18T02:00:00.000Z',
          content: `Inspecione ${projectDir}`,
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-18T02:00:01.000Z',
          model: '   ',
          tool_calls: [{ name: 'read_file', args: { Path: '"README.md"' } }],
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          created_at: '2026-12-18T02:00:02.000Z',
          content: 'conteudo',
        }),
      ].join('\n')}\n`,
      'utf8',
    );

    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);

      const streamDir = join(dataDir, 'streams', project.id);
      mkdirSync(streamDir, { recursive: true });
      writeFileSync(
        join(streamDir, 'antigravity-hooks.jsonl'),
        `${[
          JSON.stringify({
            capturedAt: '2026-12-18T02:00:00.000Z',
            payload: {
              hookEventName: 'SessionStart',
              conversationId: convId,
              transcriptPath,
            },
          }),
          JSON.stringify({
            capturedAt: '2026-12-18T02:00:01.000Z',
            payload: {
              hookEventName: 'PreToolUse',
              conversationId: convId,
              transcriptPath,
              toolCall: {
                id: 'call-1',
                name: 'read_file',
                args: { Path: 'README.md' },
              },
            },
          }),
          JSON.stringify({
            capturedAt: '2026-12-18T02:00:02.000Z',
            payload: {
              hookEventName: 'PostToolUse',
              conversationId: convId,
              transcriptPath,
              toolCall: { id: 'call-1', name: 'read_file' },
            },
          }),
        ].join('\n')}\n`,
        'utf8',
      );

      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
        dataDir,
        geminiHomeDir: geminiHome,
      });

      adapter.syncProject(project);
      const events = persistence.events.query({
        projectId: project.id,
        limit: 100,
      });
      const toolStarted = events.filter(
        (e) => e.event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED,
      );
      const toolCompleted = events.filter(
        (e) => e.event.type === CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
      );
      const userInputs = events.filter(
        (e) => e.event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
      );
      expect(toolStarted).toHaveLength(1);
      expect(toolCompleted).toHaveLength(1);
      expect(userInputs).toHaveLength(1);
    } finally {
      persistence.close();
    }
  });

  it('reconstroi pendingTools apos reiniciar adaptador com tool_call em aberto', () => {
    const root = makeTempDir('ac-ag-restart-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    const convId = 'conv-restart-1';
    const logsDir = join(
      geminiHome,
      'antigravity',
      'brain',
      convId,
      '.system_generated',
      'logs',
    );
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(logsDir, { recursive: true });

    const transcriptPath = join(logsDir, 'transcript.jsonl');
    const line1 = JSON.stringify({
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      created_at: '2026-12-18T02:00:00.000Z',
      content: `Abra ${projectDir}`,
    });
    const line2 = JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-18T02:00:01.000Z',
      tool_calls: [{ name: 'write_file', args: { Path: '"src/new.ts"' } }],
    });
    writeFileSync(transcriptPath, `${line1}\n${line2}\n`, 'utf8');

    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);
      const ingestEvents = new IngestEventsUseCase(persistence, sha256Hex);

      const firstAdapter = new AntigravityAdapter({
        persistence,
        ingestEvents,
        dataDir,
        geminiHomeDir: geminiHome,
      });
      firstAdapter.syncProject(project);

      // Simula chegada do resultado apos reiniciar o processo (nova instancia do adaptador).
      const line3 = JSON.stringify({
        step_index: 2,
        source: 'MODEL',
        type: 'GENERIC',
        created_at: '2026-12-18T02:00:02.000Z',
        content: 'Created file.',
      });
      writeFileSync(
        transcriptPath,
        `${line1}\n${line2}\n${line3}\n{malformed-json\n`,
        'utf8',
      );

      const secondAdapter = new AntigravityAdapter({
        persistence,
        ingestEvents,
        dataDir,
        geminiHomeDir: geminiHome,
      });
      const summary = secondAdapter.syncProject(project);
      expect(summary.diagnosticsEmitted).toBeGreaterThanOrEqual(1);

      const events = persistence.events.query({
        projectId: project.id,
        limit: 100,
      });
      const started = events.find(
        (e) => e.event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED,
      );
      const completed = events.find(
        (e) => e.event.type === CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
      );
      const fileCreated = events.find(
        (e) => e.event.type === CANONICAL_EVENT_TYPES.FILE_CREATED,
      );
      expect(completed?.event.data.toolName).toBe('write_file');
      expect(completed?.event.correlationId).toBe(started?.event.correlationId);
      expect(completed?.event.fidelity).toBe('native');
      expect(fileCreated?.event.data.path).toBe('src/new.ts');
    } finally {
      persistence.close();
    }
  });

  it('rejeita metacaracteres de shell, sanitiza YAML, preserva backup original e exibe remocao de regra no preview', () => {
    const rule = buildDiagnosticRuleContent('Proj\n---\ninjected: true');
    expect(rule).not.toContain('\ninjected: true');
    expect(rule).toContain('description: "');

    const root = makeTempDir('ac-ag-shell-');
    const projectDir = join(root, 'repo');
    mkdirSync(projectDir, { recursive: true });
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);

      for (const badDir of ['%TEMP%', 'a!b', 'a$b', 'a`b', 'a\0b']) {
        const badAdapter = new AntigravityAdapter({
          persistence,
          ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
          dataDir: join(root, badDir),
          geminiHomeDir: join(root, '.gemini'),
        });
        expect(() =>
          badAdapter.previewConfiguration({
            project,
            detailProfile: 'essential',
            enableDiagnosticRule: false,
          }),
        ).toThrow(/caracteres inválidos/i);
      }

      const dataDir = join(root, 'data');
      const agentsDir = join(projectDir, '.agents');
      mkdirSync(agentsDir, { recursive: true });
      const originalHooks = '{"user-hook":{"enabled":true}}\n';
      writeFileSync(join(agentsDir, 'hooks.json'), originalHooks, 'utf8');

      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: new IngestEventsUseCase(persistence, sha256Hex),
        dataDir,
        geminiHomeDir: join(root, '.gemini'),
      });
      adapter.applyConfiguration({
        project,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: true,
        authorized: true,
      });
      expect(readFileSync(join(agentsDir, 'hooks.json.bak'), 'utf8')).toBe(
        originalHooks,
      );

      // Preview ao voltar para essential deve listar remocao da regra diagnostica.
      const downgradePreview = adapter.previewConfiguration({
        project,
        detailProfile: 'essential',
        enableDiagnosticRule: false,
      });
      const deleteEntry = downgradePreview.files.find(
        (f) => f.action === 'delete',
      );
      expect(deleteEntry?.path).toContain('agent-control-observability.md');

      adapter.applyConfiguration({
        project,
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        authorized: true,
      });
      expect(
        existsSync(join(agentsDir, 'rules', 'agent-control-observability.md')),
      ).toBe(false);
      // Backup original do usuario deve permanecer intacto apos reconfiguracao.
      expect(readFileSync(join(agentsDir, 'hooks.json.bak'), 'utf8')).toBe(
        originalHooks,
      );
    } finally {
      persistence.close();
    }
  });

  it('reconcilia sessoes antigas sem hook Stop como completed (inferred), preserva duracao e suporta retomada', () => {
    const root = makeTempDir('ac-ag-stale-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    mkdirSync(projectDir, { recursive: true });

    const makeTranscript = (
      convId: string,
      lines: readonly unknown[],
      mtimeDate: Date,
    ) => {
      const logsDir = join(
        geminiHome,
        'antigravity',
        'brain',
        convId,
        '.system_generated',
        'logs',
      );
      mkdirSync(logsDir, { recursive: true });
      const filePath = join(logsDir, 'transcript.jsonl');
      writeFileSync(
        filePath,
        `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`,
        'utf8',
      );
      utimesSync(filePath, mtimeDate, mtimeDate);
      return filePath;
    };

    const t0 = new Date('2026-12-18T10:00:00.000Z');
    const tFinish = new Date('2026-12-18T10:01:00.000Z');
    // 1. Sessão antiga já finalizada com PLANNER_RESPONSE DONE sem tool_calls.
    const oldFinishedPath = makeTranscript(
      'conv-old-finished',
      [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: t0.toISOString(),
          content: `Revisar ${projectDir}`,
        },
        {
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: tFinish.toISOString(),
        },
      ],
      tFinish,
    );

    // 2. Sessão interrompida sem PLANNER_RESPONSE final (com tool_call em aberto).
    const abandonedPath = makeTranscript(
      'conv-abandoned',
      [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: t0.toISOString(),
          content: `Rodar testes em ${projectDir}`,
        },
        {
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: tFinish.toISOString(),
          tool_calls: [
            { name: 'run_command', args: { CommandLine: '"npm test"' } },
          ],
        },
      ],
      tFinish,
    );

    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);

      let currentNow = new Date('2026-12-18T10:01:30.000Z'); // 30s após mtime -> ainda ativas.
      const ingestEvents = new IngestEventsUseCase(
        persistence,
        sha256Hex,
        {},
        () => currentNow,
      );
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents,
        dataDir,
        geminiHomeDir: geminiHome,
        now: () => currentNow,
      });

      // Com apenas 30s de inatividade, ambas continuam running.
      adapter.syncProject(project);
      expect(persistence.sessions.findById('conv-old-finished')?.status).toBe(
        'running',
      );
      expect(persistence.sessions.findById('conv-abandoned')?.status).toBe(
        'running',
      );

      // Após 3 minutos sem escrita (!tRead.changed): sessão com turno finalizado vira completed,
      // enquanto a sessão com tool_call em aberto ainda aguarda limiar de abandono (15 min).
      currentNow = new Date('2026-12-18T10:04:00.000Z');
      const midSync = adapter.syncProject(project);
      expect(midSync.eventsAccepted).toBe(1);
      const finishedSession =
        persistence.sessions.findById('conv-old-finished');
      expect(finishedSession?.status).toBe('completed');
      // endedAt deve preservar o timestamp real do último passo (não nowIso).
      expect(finishedSession?.endedAt).toBe(tFinish.toISOString());
      expect(persistence.sessions.findById('conv-abandoned')?.status).toBe(
        'running',
      );

      // Re-sync imediato não gera duplicatas.
      expect(adapter.syncProject(project).eventsAccepted).toBe(0);

      // Após 20 minutos sem escrita: sessão abandonada também vira completed (inferred).
      currentNow = new Date('2026-12-18T10:21:00.000Z');
      const lateSync = adapter.syncProject(project);
      expect(lateSync.eventsAccepted).toBe(1);
      expect(persistence.sessions.findById('conv-abandoned')?.status).toBe(
        'completed',
      );

      // Sessão órfã em running cujo transcript sumiu do disco também é reconciliada após 15 min.
      rmSync(abandonedPath, { force: true });
      ingestEvents.execute([
        {
          nativeId: 'ag:conv-orphan:session.started',
          source: { harness: 'antigravity', adapterVersion: '0.2.0' },
          projectId: project.id,
          sessionId: 'conv-orphan',
          occurredAt: '2026-12-18T09:00:00.000Z',
          receivedAt: '2026-12-18T09:00:01.000Z',
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
      ]);
      expect(persistence.sessions.findById('conv-orphan')?.status).toBe(
        'running',
      );
      adapter.syncProject(project);
      expect(persistence.sessions.findById('conv-orphan')?.status).toBe(
        'completed',
      );

      // Retomada: novo prompt na conversa concluída volta status para running e depois conclui novamente.
      const tResume = new Date('2026-12-18T10:25:00.000Z');
      const tResumeDone = new Date('2026-12-18T10:25:20.000Z');
      currentNow = new Date('2026-12-18T10:25:25.000Z');
      writeFileSync(
        oldFinishedPath,
        `${[
          {
            step_index: 0,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            created_at: t0.toISOString(),
            content: `Revisar ${projectDir}`,
          },
          {
            step_index: 1,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: tFinish.toISOString(),
          },
          {
            step_index: 2,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            created_at: tResume.toISOString(),
            content: 'Novo prompt na mesma conversa',
          },
          {
            step_index: 3,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: tResumeDone.toISOString(),
          },
        ]
          .map((l) => JSON.stringify(l))
          .join('\n')}\n`,
        'utf8',
      );
      utimesSync(oldFinishedPath, tResumeDone, tResumeDone);

      adapter.syncProject(project);
      const resumedSession = persistence.sessions.findById('conv-old-finished');
      expect(resumedSession?.status).toBe('running');
      expect(resumedSession?.endedAt).toBeUndefined();

      currentNow = new Date(
        tResumeDone.getTime() + FINISHED_TURN_IDLE_MS + 1000,
      );
      adapter.syncProject(project);
      const completedAgain = persistence.sessions.findById('conv-old-finished');
      expect(completedAgain?.status).toBe('completed');
      expect(completedAgain?.endedAt).toBe(tResumeDone.toISOString());
    } finally {
      persistence.close();
    }
  });

  it('trata bordas de reconciliacao: cauda >16KB, linha parcial, reinicio com pendingTools, retomada via hook/failed e eventos nao-retomada', () => {
    const root = makeTempDir('ac-ag-edges-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    mkdirSync(projectDir, { recursive: true });

    const writeConvTranscript = (
      convId: string,
      rawContent: string,
      mtimeDate: Date,
    ) => {
      const logsDir = join(
        geminiHome,
        'antigravity',
        'brain',
        convId,
        '.system_generated',
        'logs',
      );
      mkdirSync(logsDir, { recursive: true });
      const filePath = join(logsDir, 'transcript.jsonl');
      writeFileSync(filePath, rawContent, 'utf8');
      utimesSync(filePath, mtimeDate, mtimeDate);
      return filePath;
    };

    const t0 = new Date('2026-12-18T11:00:00.000Z');
    const tDone = new Date('2026-12-18T11:01:00.000Z');

    // 1. Resposta final > 16 KB (40 KB): leitura expansiva preserva isFinishedTurn e lastCreatedAt.
    const hugePayload = 'x'.repeat(40 * 1024);
    writeConvTranscript(
      'conv-large-tail',
      `${[
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: t0.toISOString(),
          content: `Analisar ${projectDir}`,
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: tDone.toISOString(),
          content: hugePayload,
        }),
      ].join('\n')}\n`,
      tDone,
    );

    // 2. Linha final parcialmente escrita/corrompida após PLANNER_RESPONSE DONE anterior -> NÃO pode retroceder.
    writeConvTranscript(
      'conv-partial-tail',
      `${[
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: t0.toISOString(),
          content: `Abrir ${projectDir}`,
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: tDone.toISOString(),
        }),
        '{"step_index":2,"source":"USER_EXPLICIT","type":"USER_INPUT"',
      ].join('\n')}`,
      tDone,
    );

    // 3. Ferramenta pendente aberta antes de PLANNER_RESPONSE DONE sem tool_calls -> após restart,
    // deve reconstruir pendingTools e NÃO fechar em 2 min.
    writeConvTranscript(
      'conv-restart-pending',
      `${[
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          created_at: t0.toISOString(),
          content: `Executar em ${projectDir}`,
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-18T11:00:30.000Z',
          tool_calls: [
            { name: 'run_command', args: { CommandLine: '"sleep 60"' } },
          ],
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: tDone.toISOString(),
        }),
      ].join('\n')}\n`,
      tDone,
    );

    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);

      let currentNow = new Date(tDone.getTime() + 30_000);
      const makeAdapter = () =>
        new AntigravityAdapter({
          persistence,
          ingestEvents: new IngestEventsUseCase(
            persistence,
            sha256Hex,
            {},
            () => currentNow,
          ),
          dataDir,
          geminiHomeDir: geminiHome,
          now: () => currentNow,
        });

      // Primeira ingestão (30s): todas running.
      makeAdapter().syncProject(project);
      expect(persistence.sessions.findById('conv-large-tail')?.status).toBe(
        'running',
      );
      expect(persistence.sessions.findById('conv-partial-tail')?.status).toBe(
        'running',
      );
      expect(
        persistence.sessions.findById('conv-restart-pending')?.status,
      ).toBe('running');

      // Reinicia adaptador com 3 min de inatividade (nova instância sem #transcriptStates em memória).
      currentNow = new Date(tDone.getTime() + FINISHED_TURN_IDLE_MS + 60_000);
      makeAdapter().syncProject(project);

      // Cauda > 16 KB fecha corretamente com timestamp exato.
      const large = persistence.sessions.findById('conv-large-tail');
      expect(large?.status).toBe('completed');
      expect(large?.endedAt).toBe(tDone.toISOString());

      // Linha final parcial NÃO retrocede para o DONE anterior -> continua running até 15 min.
      expect(persistence.sessions.findById('conv-partial-tail')?.status).toBe(
        'running',
      );

      // Reinício com pendingTools em aberto reconstrói estado e aguarda limiar de 15 min.
      expect(
        persistence.sessions.findById('conv-restart-pending')?.status,
      ).toBe('running');

      // Retomada via hook sem nova escrita no transcript não fecha prematuramente nem colide nativeId.
      const ingest = new IngestEventsUseCase(
        persistence,
        sha256Hex,
        {},
        () => currentNow,
      );
      const hookResumeAt = new Date(currentNow.getTime() - 1000).toISOString();
      ingest.execute([
        {
          nativeId: 'ag-hook:conv-large-tail:pre:resume-1',
          source: {
            harness: 'antigravity',
            adapterVersion: '0.2.0',
            originalEventType: 'hook:PreToolUse',
          },
          projectId: project.id,
          sessionId: 'conv-large-tail',
          occurredAt: hookResumeAt,
          receivedAt: currentNow.toISOString(),
          actor: { id: 'conv-large-tail', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId: 'resume-1',
            toolName: 'read_file',
            status: 'running',
          },
          fidelity: 'native',
        },
      ]);
      const reopenedByHook = persistence.sessions.findById('conv-large-tail');
      expect(reopenedByHook?.status).toBe('running');
      expect(reopenedByHook?.endedAt).toBeUndefined();

      // Sync imediato após hook NÃO pode fechar com base no mtime antigo do transcript.
      makeAdapter().syncProject(project);
      expect(persistence.sessions.findById('conv-large-tail')?.status).toBe(
        'running',
      );

      // Após 15+ min de inatividade sem alterar o tamanho do transcript -> fecha sem colisão de nativeId.
      currentNow = new Date(
        currentNow.getTime() + ABANDONED_SESSION_IDLE_MS + 60_000,
      );
      const afterAbandon = makeAdapter().syncProject(project);
      expect(afterAbandon.eventsAccepted).toBeGreaterThanOrEqual(1);
      expect(persistence.sessions.findById('conv-large-tail')?.status).toBe(
        'completed',
      );

      // Eventos não-retomada (subagent message, diagnostic, atrasados) NÃO reabrem sessão concluída.
      const completedEndedAt =
        persistence.sessions.findById('conv-large-tail')?.endedAt ??
        currentNow.toISOString();
      ingest.execute([
        {
          nativeId: 'ag:conv-large-tail:non-resume-sub',
          source: { harness: 'antigravity', adapterVersion: '0.2.0' },
          projectId: project.id,
          sessionId: 'conv-large-tail',
          occurredAt: new Date(
            Date.parse(completedEndedAt) + 5000,
          ).toISOString(),
          receivedAt: currentNow.toISOString(),
          actor: { id: 'sub-1', kind: 'subagent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: { direction: 'inbound', visibility: 'metadata-only' },
          fidelity: 'native',
        },
        {
          nativeId: 'ag:conv-large-tail:late-tool',
          source: { harness: 'antigravity', adapterVersion: '0.2.0' },
          projectId: project.id,
          sessionId: 'conv-large-tail',
          occurredAt: completedEndedAt, // <= endedAt
          receivedAt: currentNow.toISOString(),
          actor: { id: 'conv-large-tail', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId: 'late-1',
            toolName: 'read_file',
            status: 'running',
          },
          fidelity: 'native',
        },
      ]);
      expect(persistence.sessions.findById('conv-large-tail')?.status).toBe(
        'completed',
      );

      // Retomada após SESSION_FAILED reabre para running e limpa endedAt.
      ingest.execute([
        {
          nativeId: 'ag:conv-failed:fail',
          source: { harness: 'antigravity', adapterVersion: '0.2.0' },
          projectId: project.id,
          sessionId: 'conv-failed',
          occurredAt: '2026-12-18T11:00:00.000Z',
          receivedAt: currentNow.toISOString(),
          actor: { id: 'conv-failed', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_FAILED,
          data: { terminationReason: 'ERROR' },
          fidelity: 'native',
        },
      ]);
      expect(persistence.sessions.findById('conv-failed')?.status).toBe(
        'failed',
      );
      ingest.execute([
        {
          nativeId: 'ag:conv-failed:resume-user',
          source: { harness: 'antigravity', adapterVersion: '0.2.0' },
          projectId: project.id,
          sessionId: 'conv-failed',
          occurredAt: '2026-12-18T11:05:00.000Z',
          receivedAt: currentNow.toISOString(),
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: { direction: 'inbound', visibility: 'metadata-only' },
          fidelity: 'native',
        },
      ]);
      const reopenedFailed = persistence.sessions.findById('conv-failed');
      expect(reopenedFailed?.status).toBe('running');
      expect(reopenedFailed?.endedAt).toBeUndefined();
    } finally {
      persistence.close();
    }
  });

  it('vincula workers do /swarm (add/kill fora de ordem, swarm_wait e backfill retroativo) dentro da sessão pai', () => {
    const root = makeTempDir('ac-ag-swarm-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'demo-swarm');
    mkdirSync(projectDir, { recursive: true });
    const projPosix = projectDir.replace(/\\/g, '/');

    const coordId = '10000000-0000-4000-8000-000000000001';
    const workerA = '20000000-0000-4000-8000-000000000002';
    const workerB = '30000000-0000-4000-8000-000000000003';
    const workerBackfill = '40000000-0000-4000-8000-000000000004';

    const makeTranscriptPath = (convId: string) => {
      const dir = join(
        geminiHome,
        'antigravity',
        'brain',
        convId,
        '.system_generated',
        'logs',
      );
      mkdirSync(dir, { recursive: true });
      return join(dir, 'transcript.jsonl');
    };

    const t0 = new Date('2026-12-19T06:00:00.000Z');
    const coordPath = makeTranscriptPath(coordId);
    const workerAPath = makeTranscriptPath(workerA);
    const workerBPath = makeTranscriptPath(workerB);
    const workerBfPath = makeTranscriptPath(workerBackfill);

    const writeLines = (path: string, items: unknown[]) => {
      writeFileSync(
        path,
        `${items.map((item) => JSON.stringify(item)).join('\n')}\n`,
        'utf8',
      );
    };

    // Coordenador chama swarm add para worker-a e worker-b no mesmo turno, retornando fora de ordem.
    writeLines(coordPath, [
      {
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: t0.toISOString(),
        content: `/swarm auditar ${projPosix}`,
      },
      {
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 1_000).toISOString(),
        tool_calls: [
          {
            name: 'swarm',
            args: {
              action: '"add"',
              name: '"core-audit"',
              brief: '"Auditar src/core"',
            },
          },
          {
            name: 'swarm',
            args: {
              action: '"add"',
              name: '"ui-audit"',
              brief: '"Auditar src/app"',
            },
          },
        ],
      },
      // Respostas fora de ordem: ui-audit chega primeiro!
      {
        step_index: 2,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 2_000).toISOString(),
        content: `Created At: ${t0.toISOString()}\nCompleted At: ${new Date(t0.getTime() + 2_000).toISOString()}\n{"status":"added","name":"ui-audit","conversation_id":"${workerB}"}`,
      },
      {
        step_index: 3,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 3_000).toISOString(),
        content: `Created At: ${t0.toISOString()}\nCompleted At: ${new Date(t0.getTime() + 3_000).toISOString()}\n{"status":"added","name":"core-audit","conversation_id":"${workerA}"}`,
      },
    ]);

    writeLines(workerAPath, [
      {
        step_index: 0,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 3_000).toISOString(),
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=${t0.toISOString()} sender=${coordId} priority=MESSAGE_PRIORITY_HIGH content=You have just started. Your assignment (recorded on the board as #1 for @core-audit): auditar ${projPosix}\n</SYSTEM_MESSAGE>`,
      },
      {
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 4_000).toISOString(),
        tool_calls: [{ name: 'swarm_wait', args: { since: '1' } }],
      },
      {
        step_index: 2,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 5_000).toISOString(),
        content:
          'Waiting for a message that calls on you by name, or on @all posted after #1.',
      },
    ]);

    writeLines(workerBPath, [
      {
        step_index: 0,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 2_000).toISOString(),
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=${t0.toISOString()} sender=${coordId} priority=MESSAGE_PRIORITY_HIGH content=You have just started. Your assignment (recorded on the board as #2 for @ui-audit): auditar ${projPosix}\n</SYSTEM_MESSAGE>`,
      },
    ]);

    // Worker órfão simulando banco já ingerido antes do suporte a swarm (sem AGENT_DELEGATED no pai).
    writeLines(workerBfPath, [
      {
        step_index: 0,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 3_500).toISOString(),
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=${t0.toISOString()} sender=${coordId} priority=MESSAGE_PRIORITY_HIGH content=You have just started. Your assignment (recorded on the board as #3 for @verifier): verificar ${projPosix}\n</SYSTEM_MESSAGE>`,
      },
    ]);

    let now = new Date(t0.getTime() + 10_000);
    const persistence = new SqlitePersistence(join(dataDir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'demo-swarm', rootPath: projectDir });
      authorizeCapture(persistence, project);
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
        now: () => now,
      });
      adapter.applyConfiguration({
        project,
        detailProfile: 'detailed',
        enableDiagnosticRule: false,
        authorized: true,
      });

      adapter.syncProject(project);

      const listedAfterAdd = persistence.sessions
        .listByProject(project.id)
        .map((s) => s.id);
      expect(listedAfterAdd).toContain(coordId);

      // Verifica que os eventos de delegação do swarm foram persistidos com role correto (mesmo fora de ordem).
      const delegated = persistence.events.query({
        projectId: project.id,
        sessionId: coordId,
        type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
        order: 'asc',
        limit: 20,
      });
      const roleByChild = new Map(
        delegated.map((r) => [
          String(r.event.data.toAgentId),
          String(r.event.data.role),
        ]),
      );
      expect(roleByChild.get(workerA)).toBe('core-audit');
      expect(roleByChild.get(workerB)).toBe('ui-audit');
      // Durante corrida de flush (< FINISHED_TURN_IDLE_MS), backfill derivado aguarda para não duplicar `derived` + `native`.
      expect(roleByChild.get(workerBackfill)).toBeUndefined();

      // Worker estacionado em `swarm_wait` emite PHASE_CHANGED(waiting) e NÃO é encerrado em 2 min enquanto o coordenador ainda está running.
      const waitingPhase = persistence.events.query({
        projectId: project.id,
        sessionId: workerA,
        type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
        limit: 10,
      });
      expect(waitingPhase.some((r) => r.event.data.phase === 'waiting')).toBe(
        true,
      );

      const mtimeOld = new Date(t0.getTime() + 5_000);
      utimesSync(workerAPath, mtimeOld, mtimeOld);
      now = new Date(t0.getTime() + FINISHED_TURN_IDLE_MS + 30_000);
      adapter.syncProject(project);
      expect(persistence.sessions.findById(workerA)?.status).toBe('running');

      // Após o pai ficar ocioso >= FINISHED_TURN_IDLE_MS, o backfill derivado vincula o worker órfão como `@verifier`.
      const delegatedAfterIdle = persistence.events.query({
        projectId: project.id,
        sessionId: coordId,
        type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
        order: 'asc',
        limit: 20,
      });
      expect(
        delegatedAfterIdle.find(
          (r) => String(r.event.data.toAgentId) === workerBackfill,
        )?.event.data.role,
      ).toBe('verifier');

      // Novo adapter (simulando reinício do app) hidrata `swarmWorkersByName` do SQLite e processa `swarm kill`.
      const restartedAdapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
        now: () => now,
      });
      writeLines(coordPath, [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: t0.toISOString(),
          content: `/swarm auditar ${projPosix}`,
        },
        {
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(t0.getTime() + 1_000).toISOString(),
          tool_calls: [
            {
              name: 'swarm',
              args: {
                action: '"add"',
                name: '"core-audit"',
                brief: '"Auditar src/core"',
              },
            },
            {
              name: 'swarm',
              args: {
                action: '"add"',
                name: '"ui-audit"',
                brief: '"Auditar src/app"',
              },
            },
          ],
        },
        {
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: new Date(t0.getTime() + 2_000).toISOString(),
          content: `Created At: ${t0.toISOString()}\nCompleted At: ${new Date(t0.getTime() + 2_000).toISOString()}\n{"status":"added","name":"ui-audit","conversation_id":"${workerB}"}`,
        },
        {
          step_index: 3,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: new Date(t0.getTime() + 3_000).toISOString(),
          content: `Created At: ${t0.toISOString()}\nCompleted At: ${new Date(t0.getTime() + 3_000).toISOString()}\n{"status":"added","name":"core-audit","conversation_id":"${workerA}"}`,
        },
        {
          step_index: 4,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(t0.getTime() + 10_000).toISOString(),
          tool_calls: [
            {
              name: 'swarm',
              args: { action: '"kill"', name: '"core-audit"' },
            },
          ],
        },
        {
          step_index: 5,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: new Date(t0.getTime() + 11_000).toISOString(),
          content: `Created At: ${t0.toISOString()}\nCompleted At: ${new Date(t0.getTime() + 11_000).toISOString()}\n{"status":"killed","name":"core-audit"}`,
        },
      ]);
      now = new Date(t0.getTime() + FINISHED_TURN_IDLE_MS + 35_000);
      restartedAdapter.syncProject(project);

      expect(persistence.sessions.findById(workerA)?.status).toBe('completed');
      const agentCompleted = persistence.events.query({
        projectId: project.id,
        sessionId: coordId,
        type: CANONICAL_EVENT_TYPES.AGENT_COMPLETED,
        limit: 10,
      });
      expect(
        agentCompleted.some(
          (r) =>
            r.event.actor?.id === workerA &&
            r.event.data.terminationReason === 'swarm-killed',
        ),
      ).toBe(true);

      // `swarm kill` com resposta JSON de erro brando NAO encerra workerB falsamente.
      writeLines(coordPath, [
        {
          step_index: 6,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(t0.getTime() + 12_000).toISOString(),
          tool_calls: [
            { name: 'swarm', args: { action: '"kill"', name: '"ui-audit"' } },
          ],
        },
        {
          step_index: 7,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: new Date(t0.getTime() + 13_000).toISOString(),
          content: `Created At: ${t0.toISOString()}\nCompleted At: ${new Date(t0.getTime() + 13_000).toISOString()}\n{"status":"error","message":"worker not found"}`,
        },
      ]);
      restartedAdapter.syncProject(project);
      expect(persistence.sessions.findById(workerB)?.status).toBe('running');
    } finally {
      persistence.close();
    }
  });

  it('sanitiza coletor conforme detailProfile, preserva allow em Stop >2MB e filtra error de PostToolUse', () => {
    const dir = makeTempDir('ac-ag-priv-');
    const streamPath = join(dir, 'hooks.jsonl');
    const collectorPath = join(dir, 'collector.mjs');
    writeFileSync(
      collectorPath,
      buildCollectorScriptContent(streamPath, 'essential'),
      'utf8',
    );

    const out = execFileSync(process.execPath, [collectorPath], {
      input: JSON.stringify({
        hookEventName: 'PostToolUse',
        conversationId: 'c1',
        toolCall: {
          id: 't1',
          name: 'write_file',
          args: { Content: 'SUPER_SECRET_TOKEN' },
        },
        error: 'RAW_SECRET_STDERR',
      }),
      encoding: 'utf8',
    });
    expect(out.trim()).toBe('{}');
    const storedLine = readFileSync(streamPath, 'utf8');
    expect(storedLine).not.toContain('SUPER_SECRET_TOKEN');
    expect(storedLine).not.toContain('RAW_SECRET_STDERR');
    expect(storedLine).toContain('"error":"redacted"');

    // Stop > 2 MB mantém resposta fail-open `{"decision":"allow"}`.
    const bigStop = JSON.stringify({
      hookEventName: 'Stop',
      pad: 'x'.repeat(2 * 1024 * 1024 + 1024),
    });
    const stopOut = execFileSync(process.execPath, [collectorPath], {
      input: bigStop,
      encoding: 'utf8',
    });
    expect(JSON.parse(stopOut.trim())).toEqual({ decision: 'allow' });

    // PostToolUse em perfil `essential` omite output bruto e trata whitespace-only como sucesso.
    const postErrEssential = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T06:00:00.000Z',
        payload: {
          hookEventName: 'PostToolUse',
          conversationId: 'c1',
          toolCall: { id: 't2', name: 'run_command' },
          error: 'SECRET_ERR_DETAIL',
        },
      },
      {
        projectId: 'p1',
        sourcePath: streamPath,
        detailProfile: 'essential',
        receivedAt: '2026-12-19T06:00:00.000Z',
        lineNumber: 1,
      },
    );
    expect(postErrEssential.events[0]?.type).toBe(
      CANONICAL_EVENT_TYPES.TOOL_FAILED,
    );
    expect(postErrEssential.events[0]?.data.output).toBeUndefined();

    const postWhitespace = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T06:00:00.000Z',
        payload: {
          hookEventName: 'PostToolUse',
          conversationId: 'c1',
          toolCall: { id: 't3', name: 'run_command' },
          error: '   ',
        },
      },
      {
        projectId: 'p1',
        sourcePath: streamPath,
        detailProfile: 'diagnostic',
        receivedAt: '2026-12-19T06:00:00.000Z',
        lineNumber: 2,
      },
    );
    expect(postWhitespace.events[0]?.type).toBe(
      CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
    );
  });

  it('cobre Lote 3: \\\\ no Windows, linha >4MB, pendingTools em USER_INPUT, UTF-8 multibyte, >50 hook tools e dedup de caminho', () => {
    // A-07: caminho double-JSON-encoded (`\\\\`) no Windows.
    expect(
      textReferencesProjectRoot(
        '{"cwd":"C:\\\\\\\\Users\\\\\\\\dev\\\\\\\\MyRepo"}',
        'C:\\Users\\dev\\MyRepo',
        'win32',
      ),
    ).toBe(true);

    // A-11 + M-26: USER_INPUT limpa pendingTools; step_index ausente usa lineNumber sem SESSION_STARTED falso.
    const state = createTranscriptCorrelationState();
    parseAntigravityTranscriptRecord(
      {
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        tool_calls: [{ name: 'read_file', args: { Path: '"a.ts"' } }],
      },
      {
        projectId: 'p1',
        conversationId: 'c1',
        sourcePath: 't.jsonl',
        detailProfile: 'essential',
        receivedAt: '2026-12-19T06:00:00.000Z',
        state,
        lineNumber: 1,
      },
    );
    expect(state.pendingTools).toHaveLength(1);
    const resumed = parseAntigravityTranscriptRecord(
      {
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        content: 'Novo turno após cancelamento',
      },
      {
        projectId: 'p1',
        conversationId: 'c1',
        sourcePath: 't.jsonl',
        detailProfile: 'detailed',
        receivedAt: '2026-12-19T06:00:05.000Z',
        state,
        lineNumber: 7,
      },
    );
    expect(state.pendingTools).toHaveLength(0);
    expect(
      resumed.some((e) => e.type === CANONICAL_EVENT_TYPES.SESSION_STARTED),
    ).toBe(false);
    expect(resumed[0]?.sequence).toBe(7);

    // invoke_subagent com TypeName whitespace nao emite typeName vazio (evita rejeicao em M-07).
    parseAntigravityTranscriptRecord(
      {
        step_index: 8,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'invoke_subagent',
            args: { Role: '"Helper"', TypeName: '"   "', Prompt: '"Check"' },
          },
        ],
      },
      {
        projectId: 'p1',
        conversationId: 'c1',
        sourcePath: 't.jsonl',
        detailProfile: 'essential',
        receivedAt: '2026-12-19T06:00:06.000Z',
        state,
        lineNumber: 8,
      },
    );
    const subResp = parseAntigravityTranscriptRecord(
      {
        step_index: 9,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        content: '{"conversationId":"child-ws-1"}',
      },
      {
        projectId: 'p1',
        conversationId: 'c1',
        sourcePath: 't.jsonl',
        detailProfile: 'essential',
        receivedAt: '2026-12-19T06:00:07.000Z',
        state,
        lineNumber: 9,
      },
    );
    const delegatedEvt = subResp.find(
      (e) => e.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
    );
    expect(delegatedEvt).toBeDefined();
    expect(delegatedEvt?.data.typeName).toBeUndefined();
    expect(
      validateIngestEventInput(delegatedEvt, '2026-12-19T06:00:07.000Z').ok,
    ).toBe(true);

    // M-26: hook-parser faz trim de toolCall.name e toolCall.id vazios/espacos.
    const hookTrim = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T06:00:00.000Z',
        payload: {
          hookEventName: 'PreToolUse',
          conversationId: 'c1',
          toolCall: { id: '   ', name: '  write_file  ' },
        },
      },
      {
        projectId: 'p1',
        sourcePath: 'h.jsonl',
        detailProfile: 'essential',
        receivedAt: '2026-12-19T06:00:00.000Z',
        lineNumber: 9,
      },
    );
    expect(hookTrim.events[0]?.data.toolName).toBe('write_file');
    expect(hookTrim.events[0]?.data.invocationId).toBe(
      'line-9-2026-12-19T06:00:00.000Z',
    );

    // A-08 + A-10: linha >4MB nao trava o cursor e emite OVERSIZED_RECORD_SKIPPED;
    // transcript com bytes pendentes nao encerra prematuramente.
    const root = makeTempDir('ac-ag-oversized-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    mkdirSync(projectDir, { recursive: true });
    const convId = '50000000-0000-4000-8000-000000000005';
    const logDir = join(
      geminiHome,
      'antigravity',
      'brain',
      convId,
      '.system_generated',
      'logs',
    );
    mkdirSync(logDir, { recursive: true });
    const transcriptPath = join(logDir, 'transcript.jsonl');
    const t0 = new Date('2026-12-19T06:00:00.000Z');
    const oversizedLine = JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: t0.toISOString(),
      content: 'x'.repeat(4 * 1024 * 1024 + 256),
    });
    // Também inclui caractere UTF-8 multibyte ('ç', 'ã') para validar M-25 na reconstrução.
    const utf8Pad = 'ção '.repeat(16_380);
    writeFileSync(
      transcriptPath,
      `${JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: t0.toISOString(),
        content: `abrir ${projectDir.replace(/\\/g, '/')} ${utf8Pad}`,
      })}\n${oversizedLine}\n${JSON.stringify({
        step_index: 2,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date(t0.getTime() + 1_000).toISOString(),
        tool_calls: [],
      })}\n`,
      'utf8',
    );
    const oldMtime = new Date(t0.getTime() + 1_000);
    utimesSync(transcriptPath, oldMtime, oldMtime);

    const persistence = new SqlitePersistence(join(dataDir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      authorizeCapture(persistence, project);
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
        now: () => new Date(t0.getTime() + FINISHED_TURN_IDLE_MS + 10_000),
        // Um lote por ciclo, para observar a leitura parcial.
        syncTimeBudgetMs: 0,
      });

      // 1o sync lê lote 1 (USER_INPUT) e para antes da linha >4MB -> não fecha prematuramente!
      adapter.syncProject(project);
      expect(persistence.sessions.findById(convId)?.status).toBe('running');

      // 2o sync pula a linha >4MB e emite diagnóstico OVERSIZED_RECORD_SKIPPED.
      adapter.syncProject(project);
      const diags = persistence.events.query({
        projectId: project.id,
        type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
        limit: 20,
      });
      expect(
        diags.some((r) => r.event.data.code === 'OVERSIZED_RECORD_SKIPPED'),
      ).toBe(true);

      // 3o sync lê o PLANNER_RESPONSE final e então permite reconciliação.
      adapter.syncProject(project);
      expect(persistence.sessions.findById(convId)?.status).toBe('completed');

      // M-31: uninstall limpa caches sem erro.
      adapter.uninstall(project);
    } finally {
      persistence.close();
    }
  });
});

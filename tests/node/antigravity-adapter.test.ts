import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AntigravityAdapter,
  isTrustedTranscriptPath,
  textReferencesProjectRoot,
} from '../../src/adapters/harness/antigravity';
import { CANONICAL_EVENT_TYPES } from '../../src/core/events';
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

  it('ingere fixture real anonimizada sem coletar tokens e diferencia perfis', () => {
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

      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
      });

      expect(adapter.detect().detected).toBe(true);

      // Perfil Essencial: nao grava payloads nem tokens.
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

      // Nenhuma metrica de tokens pode vazar para o banco.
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
});

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCollectorScriptContent } from '../../src/adapters/harness/antigravity/collector-template';
import { shapeMessageData } from '../../src/adapters/harness/transcript/shaping';
import {
  CANONICAL_EVENT_TYPES,
  maskAndTruncate,
  maskSecrets,
  SECRET_MASK,
} from '../../src/core/events';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

// Montados em partes para que nenhum verificador de segredos confunda o teste com um vazamento.
const FAKE_KEY = `sk-ant-${'a1B2'.repeat(8)}`;
const FAKE_GITHUB = `ghp_${'x9'.repeat(18)}`;

describe('mascaramento de segredos', () => {
  it.each([
    [`use ${FAKE_KEY} agora`, `use ${SECRET_MASK} agora`],
    [`git clone com ${FAKE_GITHUB}`, `git clone com ${SECRET_MASK}`],
    [
      `Authorization: Bearer ${'ab12'.repeat(6)}`,
      `Authorization: Bearer ${SECRET_MASK}`,
    ],
    [
      'postgres://app:s3nh4!forte@db:5432/x',
      `postgres://app:${SECRET_MASK}@db:5432/x`,
    ],
    ['DB_PASSWORD=correcthorse', `DB_PASSWORD=${SECRET_MASK}`],
    ['{"apiKey": "abc12345xyz"}', `{"apiKey": "${SECRET_MASK}"}`],
    ['{\\"apiKey\\":\\"abc12345xyz\\"}', `{\\"apiKey\\":\\"${SECRET_MASK}\\"}`],
    [
      `Authorization: Basic ${'dXNlcjpz'.repeat(2)}`,
      `Authorization: Basic ${SECRET_MASK}`,
    ],
    ['cli --auth-token abcdefgh run', `cli --auth-token ${SECRET_MASK} run`],
    ['login password=p@ssw0rd!x ok', `login password=${SECRET_MASK} ok`],
    ['senha: abc12345xyz', `senha: ${SECRET_MASK}`],
    [
      `-----BEGIN RSA ${'PRIVATE'} KEY-----\nMIIE\n-----END RSA ${'PRIVATE'} KEY-----`,
      SECRET_MASK,
    ],
  ])('oculta o segredo de %j', (input, expected) => {
    expect(maskSecrets(input)).toBe(expected);
  });

  it.each([
    'const token: string = readToken();',
    'password: process.env.DB_PASSWORD2',
    'API_KEY=$OTHER_KEY',
    'const password=getPassword2();',
    'cli --token $TOKEN_2 --password --verbose',
    'input_tokens: 123456789',
    'https://example.com:8080/a@b',
    'src/token-store/access-token.test.ts',
    'risk-assessment-for-the-whole-project-2026',
  ])('não altera %j', (text) => {
    expect(maskSecrets(text)).toBe(text);
  });

  it('não deixa passar o começo de um segredo cortado pelo limite', () => {
    const shaped = maskAndTruncate(`${'x'.repeat(270)} ${FAKE_KEY}`, 280);
    expect(shaped).not.toContain('sk-ant');
    expect(
      JSON.stringify(shapeMessageData({}, `chave ${FAKE_KEY}`, 'diagnostic')),
    ).not.toContain(FAKE_KEY);
  });

  it('processa um texto grande sem travar', () => {
    const startedAt = performance.now();
    maskSecrets('token_-a1'.repeat(3_000));
    maskSecrets('A_'.repeat(12_000));
    maskSecrets(`${'a'.repeat(20_000)}://`);
    expect(performance.now() - startedAt).toBeLessThan(1_000);
  });

  it('mascara todo evento gravado, em qualquer profundidade', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const now = '2026-12-20T10:00:00.000Z';
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'p1', rootPath: tmpdir() });
      const outcome = new IngestEventsUseCase(persistence, sha256Hex).execute([
        {
          nativeId: 'n1',
          source: { harness: 'codex', adapterVersion: '1' },
          projectId: project.id,
          sessionId: 's1',
          occurredAt: now,
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId: 'i1',
            toolName: 'x',
            status: 'running',
            input: { env: [{ password: 'curta' }], cmd: `echo ${FAKE_KEY}` },
          },
          fidelity: 'native',
        },
      ]);
      expect(outcome.acceptedCount).toBe(1);
      const [stored] = persistence.events.query({
        projectId: project.id,
        limit: 1,
      });
      expect(stored?.event.data.input).toEqual({
        env: [{ password: SECRET_MASK }],
        cmd: `echo ${SECRET_MASK}`,
      });
    } finally {
      persistence.close();
    }
  });

  it('o coletor de hooks não grava segredos no stream', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ac-secret-'));
    try {
      const streamPath = join(dir, 'hooks.jsonl');
      const collectorPath = join(dir, 'collector.mjs');
      writeFileSync(
        collectorPath,
        buildCollectorScriptContent(streamPath, 'diagnostic'),
      );
      execFileSync(process.execPath, [collectorPath], {
        input: JSON.stringify({
          hookEventName: 'PostToolUse',
          toolCall: { args: { cmd: `x ${FAKE_KEY}`, token: 'curta' } },
          error: `falhou com ${FAKE_GITHUB}`,
        }),
      });
      const stored = readFileSync(streamPath, 'utf8');
      expect(stored).not.toContain(FAKE_KEY);
      expect(stored).not.toContain(FAKE_GITHUB);
      expect(stored).not.toContain('curta');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

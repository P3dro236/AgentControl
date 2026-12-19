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
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpAiGateway } from '../../src/adapters/ai/http-ai-gateway';
import { parseAntigravityHookRecord } from '../../src/adapters/harness/antigravity/hook-parser';
import {
  HOOK_ENTRY_KEY,
  uninstallAntigravityConfiguration,
} from '../../src/adapters/harness/antigravity/hooks-configurator';
import type {
  EventQueryFilter,
  PersistedEvent,
} from '../../src/core/domain/event-query';
import { buildOverviewMarkdownReport } from '../../src/core/domain/history-reports';
import { cleanAgentMessageText } from '../../src/core/domain/message-text';
import type { ProjectRecord } from '../../src/core/domain/project';
import { parseUnifiedGitDiff } from '../../src/core/domain/project-files';
import {
  computeTurnSlices,
  extractNormalizedPromptText,
  extractPromptTitleFromEvent,
} from '../../src/core/domain/session-turns';
import {
  detectSkillConflicts,
  type SkillSummary,
} from '../../src/core/domain/skills';
import {
  CANONICAL_EVENT_TYPES,
  type CanonicalEvent,
} from '../../src/core/events/canonical-event';
import { canonicalJsonStringify } from '../../src/core/events/deduplication';
import type { CredentialStorePort } from '../../src/core/ports/credential-store-port';
import type {
  EventRepositoryPort,
  PreferencesRepositoryPort,
} from '../../src/core/ports/persistence-port';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { QueryEventsUseCase } from '../../src/core/use-cases/query-events';
import { sha256Hex } from '../../src/infrastructure/filesystem/hash';
import { IncrementalJsonlIngestor } from '../../src/infrastructure/filesystem/incremental-jsonl-ingestor';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';
import { SkillsTerminalRunner } from '../../src/infrastructure/process/skills-terminal-runner';
import { replaceMarkdownBlockText } from '../../src/shared/utils/markdown-parser';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeProject(rootPath: string): ProjectRecord {
  return {
    id: 'proj-lote5',
    name: 'Lote 5',
    rootPath,
    memoryLocation: 'project',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
}

function makeEvent(
  id: string,
  rowSeq: number,
  occurredAt: string,
  overrides: Partial<CanonicalEvent> = {},
): PersistedEvent {
  return {
    rowSeq,
    dedupKey: `dedup-${id}`,
    event: {
      id,
      schemaVersion: 1,
      projectId: 'proj-lote5',
      sessionId: 'sess-1',
      source: { harness: 'antigravity', adapterVersion: '0.1.0' },
      occurredAt,
      receivedAt: occurredAt,
      actor: { id: 'user-1', kind: 'user' },
      type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
      data: { content: 'Ola' },
      fidelity: 'native',
      ...overrides,
    },
  };
}

function makeSkillSummary(
  scope: 'global' | 'project',
  slug: string,
  relativePath: string,
  displayName = slug,
): SkillSummary {
  return {
    scope,
    relativePath,
    slug,
    displayName,
    description: '',
    categoryLabel: 'Workflow',
    categoryFolder: 'workflow',
    sizeBytes: 10,
    updatedAt: '2026-12-19T00:00:00.000Z',
    hasExtraFiles: false,
  };
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Lote 5 hardening regressions', () => {
  it('B-01/B-04: evita coalescencia sem timeline completa, usa fallback summary e exige tag balanceada', () => {
    const p1 = makeEvent('p1', 1, '2026-12-19T10:00:00.000Z', {
      data: {
        content: '<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>',
        summary: 'Prompt real',
      },
    });
    const p2 = makeEvent('p2', 2, '2026-12-19T10:01:00.000Z', {
      data: {
        content: '<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>',
        summary: 'Prompt real',
      },
    });

    expect(extractNormalizedPromptText(p1.event)).toBe('Prompt real');
    expect(extractPromptTitleFromEvent(p1.event)).toBe('Prompt real');
    expect(computeTurnSlices([p1, p2], undefined)).toHaveLength(2);

    const twinTags =
      '<USER_REQUEST>primeiro</USER_REQUEST> meio <USER_REQUEST>segundo</USER_REQUEST>';
    const visible = cleanAgentMessageText(twinTags);
    expect(visible).toContain('primeiro');
    expect(visible).toContain('segundo');
  });

  it('B-02: normaliza timestamps com offset para UTC e usa caminho desc em turnos', () => {
    const prompt1 = makeEvent('t1', 1, '2026-12-19T10:00:00.000Z', {
      data: { content: 'Turno 1' },
    });
    const ev2 = makeEvent('e2', 2, '2026-12-19T10:00:01.000Z', {
      type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
      actor: { id: 'ag', kind: 'agent' },
      data: { toolName: 'read_file' },
    });
    const ev3 = makeEvent('e3', 3, '2026-12-19T10:00:05.000Z', {
      type: CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
      actor: { id: 'ag', kind: 'agent' },
      data: { toolName: 'read_file' },
    });
    const records = [prompt1, ev2, ev3];
    const seenFilters: EventQueryFilter[] = [];
    const repo: EventRepositoryPort = {
      insertIfAbsent: () => true,
      listUserPromptEvents: () => [prompt1],
      query: (filter) => {
        seenFilters.push(filter);
        const items =
          filter.order === 'desc' && filter.afterRowSeq === undefined
            ? [...records].reverse()
            : records;
        return items.slice(0, filter.limit ?? 100);
      },
    };

    const useCase = new QueryEventsUseCase(repo);
    const out = useCase.execute({
      projectId: 'proj-lote5',
      fromOccurredAt: '2026-12-19T07:00:00-03:00',
      order: 'asc',
    });
    expect(out).toHaveLength(3);
    expect(seenFilters[0]?.fromOccurredAt).toBe('2026-12-19T10:00:00.000Z');

    const turnDesc = useCase.execute({
      projectId: 'proj-lote5',
      sessionId: 'sess-1::turn::t1',
      order: 'desc',
      limit: 2,
    });
    expect(turnDesc.map((r) => r.event.id)).toEqual(['e3', 'e2']);

    // Garante que limit === MAX_LIMIT (500) tambem usa o fast path desc com >= 500 eventos.
    const many = Array.from({ length: 505 }, (_, i) =>
      makeEvent(
        `m-${i}`,
        i + 1,
        new Date(
          Date.parse('2026-12-19T10:00:00.000Z') + i * 1000,
        ).toISOString(),
        i === 0
          ? { data: { content: 'Prompt inicial' } }
          : {
              type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
              actor: { id: 'ag', kind: 'agent' },
              data: { toolName: 'read_file' },
            },
      ),
    );
    const manyCalls: EventQueryFilter[] = [];
    const manyUseCase = new QueryEventsUseCase({
      insertIfAbsent: () => true,
      listUserPromptEvents: () => [many[0] as PersistedEvent],
      query: (filter) => {
        manyCalls.push(filter);
        return [...many].reverse().slice(0, filter.limit ?? 100);
      },
    });
    const top500 = manyUseCase.execute({
      projectId: 'proj-lote5',
      sessionId: 'sess-1::turn::m-0',
      order: 'desc',
      limit: 500,
    });
    expect(top500).toHaveLength(500);
    expect(top500[0]?.event.id).toBe('m-504');
    expect(manyCalls).toHaveLength(1);
    expect(manyCalls[0]?.limit).toBe(501);
  });

  it('B-03: parseia novo header @@ imediatamente apos hunk truncado', () => {
    const diff = [
      'diff --git a/demo.ts b/demo.ts',
      '--- a/demo.ts',
      '+++ b/demo.ts',
      '@@ -1,2 +1,2 @@',
      '-old1',
      '@@ -10,1 +10,1 @@',
      '-old10',
      '+new10',
    ].join('\n');
    const parsed = parseUnifiedGitDiff(diff);
    expect(parsed.hunks).toHaveLength(2);
    expect(parsed.hunks[0]?.oldStart).toBe(1);
    expect(parsed.hunks[1]?.oldStart).toBe(10);
  });

  it('B-05: trata ciclo/profundidade em JSON canonico, sanitiza Markdown e preserva multiplas colisoes entre escopos', () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(canonicalJsonStringify(cyclic)).toContain('[truncated]');

    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 40; i += 1) {
      deep = { next: deep };
    }
    expect(canonicalJsonStringify(deep)).toContain('[truncated]');

    const md = buildOverviewMarkdownReport({
      projectId: 'proj-lote5',
      projectName: 'Demo',
      generatedAt: '2026-12-19T00:00:00.000Z',
      filter: { projectId: 'proj-lote5' },
      totalSessionsInProject: 1,
      matchingSessionCount: 1,
      analyzedEventCount: 1,
      isTruncated: false,
      runningSessions: 0,
      completedSessions: 1,
      failedSessions: 0,
      unknownSessions: 0,
      observedLateSessions: 0,
      terminalFailureRate: 0,
      avgDurationMs: 100,
      medianDurationMs: 100,
      maxDurationMs: 100,
      totalToolInvocations: 1,
      totalToolFailures: 0,
      totalAgentFailures: 0,
      totalDiagnostics: 0,
      unassignedEventCount: 0,
      unassignedFileChangeCount: 0,
      knownToolNames: [],
      failures: [],
      sessions: [],
      tools: [],
      improvementRecommendations: [
        {
          id: 'r1',
          priority: 'alta',
          title: 'Titulo\n# Injetado',
          evidence: 'Evidencia\n- item',
          action: 'Acao\n```sh',
        },
      ],
    });
    expect(md).not.toContain('\n# Injetado');
    expect(md).not.toContain('\n```sh');

    const conflicts = detectSkillConflicts(
      'project',
      [makeSkillSummary('project', 'deploy', 'ops/deploy/SKILL.md', 'Deploy')],
      [
        makeSkillSummary('global', 'deploy', 'ops/deploy/SKILL.md', 'Deploy A'),
        makeSkillSummary('global', 'other', 'infra/other/SKILL.md', 'Deploy'),
      ],
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.paths).toEqual([
      'ops/deploy/SKILL.md',
      'global:infra/other/SKILL.md',
      'global:ops/deploy/SKILL.md',
    ]);
  });

  it('B-09: preserva multiplas linhas ao substituir bloco Markdown', () => {
    const updated = replaceMarkdownBlockText(
      'linha 1\n\nlinha 3',
      1,
      1,
      'nova A\nnova B',
    );
    expect(updated).toBe('linha 1\nnova A\nnova B\nlinha 3');
  });

  it('B-13/B-14: inclui occurredAt em nativeId sem id de chamada e remove hooks.json vazio sem criar backup', () => {
    const occurredAt = '2026-12-19T12:00:00.000Z';
    const pre = parseAntigravityHookRecord(
      {
        capturedAt: occurredAt,
        payload: {
          hookEventName: 'PreToolUse',
          conversationId: 'conv-1',
          toolCall: { name: 'read_file', args: {} },
        },
      },
      {
        projectId: 'proj-lote5',
        sourcePath: '/tmp/hooks.jsonl',
        detailProfile: 'essential',
        receivedAt: occurredAt,
        lineNumber: 7,
      },
    );
    expect(pre.events[0]?.nativeId).toContain(occurredAt);

    const stop = parseAntigravityHookRecord(
      {
        capturedAt: occurredAt,
        payload: {
          hookEventName: 'Stop',
          conversationId: 'conv-1',
          executionNum: 1,
          fullyIdle: true,
        },
      },
      {
        projectId: 'proj-lote5',
        sourcePath: '/tmp/hooks.jsonl',
        detailProfile: 'essential',
        receivedAt: occurredAt,
        lineNumber: 8,
      },
    );
    expect(stop.events[0]?.nativeId).toContain(occurredAt);

    const root = createTempDir('ac-hooks-clean-');
    const dataDir = createTempDir('ac-hooks-data-');
    const agentsDir = join(root, '.agents');
    mkdirSync(agentsDir, { recursive: true });
    writeFileSync(
      join(agentsDir, 'hooks.json'),
      JSON.stringify({ [HOOK_ENTRY_KEY]: { enabled: true } }),
      'utf8',
    );
    uninstallAntigravityConfiguration(makeProject(root), dataDir);
    expect(existsSync(join(agentsDir, 'hooks.json'))).toBe(false);
    expect(existsSync(join(agentsDir, 'hooks.json.bak'))).toBe(false);

    const thirdPartyRoot = createTempDir('ac-hooks-3p-');
    const thirdPartyAgents = join(thirdPartyRoot, '.agents');
    mkdirSync(thirdPartyAgents, { recursive: true });
    writeFileSync(
      join(thirdPartyAgents, 'hooks.json'),
      JSON.stringify({
        [HOOK_ENTRY_KEY]: { enabled: true },
        'user-custom': { enabled: true },
      }),
      'utf8',
    );
    uninstallAntigravityConfiguration(makeProject(thirdPartyRoot), dataDir);
    expect(existsSync(join(thirdPartyAgents, 'hooks.json.bak'))).toBe(true);
    const remaining = JSON.parse(
      readFileSync(join(thirdPartyAgents, 'hooks.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(remaining[HOOK_ENTRY_KEY]).toBeUndefined();
    expect(remaining['user-custom']).toBeDefined();
  });

  it('B-15: usa max_tokens 16384 na Anthropic e retorna AI_OUTPUT_TRUNCATED quando truncado', async () => {
    const prefs = new Map<string, string>();
    const preferences: PreferencesRepositoryPort = {
      get: (k) => prefs.get(k) ?? null,
      set: (k, v) => {
        prefs.set(k, v);
      },
    };
    const credentialStore: CredentialStorePort = {
      getStatus: () => ({
        backend: 'test',
        available: true,
        encryptionEnabled: true,
        keysCount: 0,
      }),
      listReferences: () => [
        {
          key: 'anthropic-key',
          label: 'Anthropic',
          createdAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
        {
          key: 'openai-key',
          label: 'OpenAI',
          createdAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
        {
          key: 'gemini-key',
          label: 'Gemini',
          createdAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
      ],
      setSecret: ({ key, label }) => ({
        key,
        label,
        createdAt: '2026-12-19T00:00:00.000Z',
        updatedAt: '2026-12-19T00:00:00.000Z',
      }),
      deleteSecret: () => true,
      readSecretInternal: () => 'sk-secret-value',
    };

    let lastAnthropicBody = '';
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      lastAnthropicBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          stop_reason: 'max_tokens',
          content: [{ type: 'text', text: '{"partial":' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const gateway = new HttpAiGateway({
      preferences,
      credentialStore,
      fetchFn: fetchMock,
    });
    gateway.setConfig({
      providerId: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      credentialKey: 'anthropic-key',
    });

    await expect(
      gateway.generateSkillQuestions({
        requestId: 'req-anth-1',
        scope: 'project',
        description: 'Gerar skill de testes',
      }),
    ).rejects.toMatchObject({ code: 'AI_OUTPUT_TRUNCATED' });
    expect(JSON.parse(lastAnthropicBody).max_tokens).toBe(16_384);

    gateway.setConfig({
      providerId: 'openai',
      model: 'gpt-4o',
      credentialKey: 'openai-key',
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            { finish_reason: 'length', message: { content: 'cortado' } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(
      gateway.generateSkillQuestions({
        requestId: 'req-oai-1',
        scope: 'project',
        description: 'Gerar skill',
      }),
    ).rejects.toMatchObject({ code: 'AI_OUTPUT_TRUNCATED' });

    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'incomplete',
          output_text: 'parcial',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(
      gateway.generateSkillQuestions({
        requestId: 'req-gem-1',
        scope: 'project',
        description: 'Gerar skill',
      }),
    ).rejects.toMatchObject({ code: 'AI_OUTPUT_TRUNCATED' });
  });

  it('B-16: faz clamp de limit e offset no repositorio SQLite de historico', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      persistence.projects.save(makeProject('/tmp/hist'));
      const res = persistence.history.searchEvents({
        projectId: 'proj-lote5',
        limit: 99_999,
        offset: -50,
      });
      expect(res.events).toEqual([]);
      expect(res.totalMatching).toBe(0);
      expect(res.limit).toBe(1_000);
      expect(res.offset).toBe(0);
    } finally {
      persistence.close();
    }
  });

  it('B-17: pula linha JSONL maior que 4 MB sem travar e rejeita symlink', () => {
    const root = createTempDir('ac-ingestor-big-');
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      persistence.projects.save(makeProject(root));
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const ingestor = new IncrementalJsonlIngestor(
        persistence.cursors,
        ingest,
      );

      const bigPath = join(root, 'big.jsonl');
      const hugeLine = `${JSON.stringify({ filler: 'a'.repeat(4 * 1024 * 1024 + 128) })}\n`;
      const secondLine = `${JSON.stringify({
        occurredAt: '2026-12-19T12:00:00.000Z',
        type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
        sessionId: 'sess-after-big',
        data: {},
        fidelity: 'native',
      })}\n`;
      writeFileSync(bigPath, hugeLine + secondLine, 'utf8');

      const firstPass = ingestor.ingestFile({
        sourceKey: 'big-src',
        projectId: 'proj-lote5',
        sourcePath: bigPath,
      });
      expect(firstPass.bytesConsumed).toBe(Buffer.byteLength(hugeLine, 'utf8'));
      expect(firstPass.linesProcessed).toBe(1);

      const secondPass = ingestor.ingestFile({
        sourceKey: 'big-src',
        projectId: 'proj-lote5',
        sourcePath: bigPath,
      });
      expect(secondPass.acceptedCount).toBe(1);

      const targetPath = join(root, 'real.jsonl');
      const linkPath = join(root, 'link.jsonl');
      writeFileSync(targetPath, secondLine, 'utf8');
      let symlinkCreated = false;
      try {
        symlinkSync(targetPath, linkPath);
        symlinkCreated = true;
      } catch {
        // Ambiente Windows sem permissao de criar symlink.
      }
      if (symlinkCreated) {
        expect(() =>
          ingestor.ingestFile({
            sourceKey: 'sym-src',
            projectId: 'proj-lote5',
            sourcePath: linkPath,
          }),
        ).toThrow();
      }

      // Linha > 4 MB sem '\n' final emite diagnostico com partial: true.
      const noNlPath = join(root, 'big-nonl.jsonl');
      writeFileSync(
        noNlPath,
        JSON.stringify({ filler: 'b'.repeat(4 * 1024 * 1024 + 64) }),
        'utf8',
      );
      const noNlRes = ingestor.ingestFile({
        sourceKey: 'big-nonl-src',
        projectId: 'proj-lote5',
        sourcePath: noNlPath,
      });
      expect(noNlRes.linesProcessed).toBe(1);
      const diag = persistence.events.query({
        projectId: 'proj-lote5',
        type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
        order: 'desc',
        limit: 5,
      });
      expect(
        diag.some(
          (ev) =>
            ev.event.data.code === 'OVERSIZED_SOURCE_RECORD' &&
            ev.event.data.partial === true,
        ),
      ).toBe(true);
    } finally {
      persistence.close();
    }
  });

  it('B-18: cancel() limpa o timer de timeout no SkillsTerminalRunner', async () => {
    const texts: string[] = [];
    const runner = new SkillsTerminalRunner({
      timeoutMs: 120,
      onEvent: (ev) => {
        for (const c of ev.snapshot.chunks) {
          texts.push(c.text);
        }
      },
    });
    const root = createTempDir('ac-term-');
    const started = runner.run({
      scope: 'project',
      projectId: 'proj-lote5',
      cwd: root,
      command: 'node -e "setTimeout(() => {}, 5000)"',
    });
    expect(started.status).toBe('running');
    expect(started.sessionId).toBeTruthy();
    runner.cancel(started.sessionId as string);
    await new Promise((r) => setTimeout(r, 350));
    expect(texts.join('')).not.toContain('tempo limite');
    runner.stopAll();
  });
});

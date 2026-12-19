import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createTranscriptCorrelationState,
  parseAntigravityTranscriptRecord,
} from '../../src/adapters/harness/antigravity';
import type { PersistedEvent } from '../../src/core/domain/event-query';
import type { SessionRecord } from '../../src/core/domain/session';
import {
  normalizeProjectRelativePath,
  projectSessionGraph,
} from '../../src/core/domain/session-graph';
import { CANONICAL_EVENT_TYPES } from '../../src/core/events/canonical-event';
import { GetSessionGraphUseCase } from '../../src/core/use-cases/get-session-graph';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const FIXTURE_PATH = resolve(
  process.cwd(),
  'tests/fixtures/antigravity/real-session-anonymized.transcript.jsonl',
);

describe('SessionGraph projection (Fase 3)', () => {
  it('retorna estado empty quando nenhuma sessao esta selecionada preservando fileChanges do projeto', () => {
    const fsEvent: PersistedEvent = {
      rowSeq: 1,
      dedupKey: 'k-fs',
      event: {
        id: 'evt-fs-1',
        schemaVersion: 1,
        source: { harness: 'filesystem', adapterVersion: '0.1.0' },
        projectId: 'p1',
        occurredAt: '2026-12-18T10:00:00.000Z',
        receivedAt: '2026-12-18T10:00:01.000Z',
        type: CANONICAL_EVENT_TYPES.FILE_MODIFIED,
        data: {
          path: 'src/index.ts',
          change: 'modified',
          source: 'filesystem',
        },
        fidelity: 'native',
      },
    };

    const model = projectSessionGraph({
      projectId: 'p1',
      projectRootPath: '/workspace/demo-app',
      session: null,
      sessionEvents: [],
      projectFileEvents: [fsEvent],
    });

    expect(model.state).toBe('empty');
    expect(model.actors).toEqual([]);
    expect(model.tools).toEqual([]);
    expect(model.edges).toEqual([]);
    expect(model.fileChanges).toHaveLength(1);
    expect(model.fileChanges[0]?.source).toBe('filesystem');
    expect(model.fileChanges[0]?.relativePath).toBe('src/index.ts');
  });

  it('projeta fixture real do Antigravity com delegacao, ida e volta, ferramentas agrupadas, fases e preservacao pos-conclusao', () => {
    const convId = '11111111-1111-4111-8111-111111111111';
    const subId = '22222222-2222-4222-8222-222222222222';
    const rawLines = readFileSync(FIXTURE_PATH, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0);
    const state = createTranscriptCorrelationState();

    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'demo-app', rootPath: '/workspace/demo-app' });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);

      for (const line of rawLines) {
        const parsed: unknown = JSON.parse(line);
        const events = parseAntigravityTranscriptRecord(parsed, {
          projectId: project.id,
          conversationId: convId,
          sourcePath: FIXTURE_PATH,
          detailProfile: 'detailed',
          receivedAt: '2026-12-18T10:00:30.000Z',
          state,
        });
        ingest.execute(events);
      }

      // Evento independente do filesystem (nao atribuido ao agente).
      ingest.execute([
        {
          source: { harness: 'filesystem', adapterVersion: '0.1.0' },
          projectId: project.id,
          occurredAt: '2026-12-18T10:00:25.000Z',
          receivedAt: '2026-12-18T10:00:25.100Z',
          type: CANONICAL_EVENT_TYPES.FILE_MODIFIED,
          data: {
            path: 'README.md',
            change: 'modified',
            source: 'filesystem',
          },
          fidelity: 'native',
        },
      ]);

      const useCase = new GetSessionGraphUseCase(persistence);
      const model = useCase.execute({
        projectId: project.id,
        sessionId: convId,
      });

      expect(model).not.toBeNull();
      expect(model?.state).toBe('active');

      // Atores: user, agente principal e subagente Independent Reviewer.
      const actorIds = model?.actors.map((a) => a.id);
      expect(actorIds).toContain('user');
      expect(actorIds).toContain(convId);
      expect(actorIds).toContain(subId);

      const mainAgent = model?.actors.find((a) => a.id === convId);
      const subAgent = model?.actors.find((a) => a.id === subId);
      expect(mainAgent?.phase).toBe('planning');
      expect(subAgent?.label).toBe('Independent Reviewer');
      expect(subAgent?.parentAgentId).toBe(convId);

      // Pares direcionais de ida e volta (main -> sub e sub -> main).
      const forward = model?.edges.find(
        (e) => e.fromNodeId === convId && e.toNodeId === subId,
      );
      const backward = model?.edges.find(
        (e) => e.fromNodeId === subId && e.toNodeId === convId,
      );
      expect(forward).toBeDefined();
      expect(forward?.hasOppositePair).toBe(true);
      expect(forward?.hasDelegation).toBe(true);
      expect(forward?.isReturnFlow).toBe(false);
      expect(backward).toBeDefined();
      expect(backward?.hasOppositePair).toBe(true);
      expect(backward?.isReturnFlow).toBe(true);

      // Ferramenta run_command agrupada (2 invocacoes, 1 falha exitCode 1, CommandLine preservado).
      const runCmd = model?.tools.find(
        (t) => t.agentId === convId && t.toolName === 'run_command',
      );
      expect(runCmd?.invocationCount).toBe(2);
      expect(runCmd?.succeededCount).toBe(1);
      expect(runCmd?.failedCount).toBe(1);
      expect(
        runCmd?.invocations.some((i) => i.commandLine === 'npm test'),
      ).toBe(true);
      expect(
        runCmd?.invocations.some(
          (i) => i.commandLine === 'npm run lint' && i.exitCode === 1,
        ),
      ).toBe(true);

      // Distincao harness vs filesystem nos arquivos alterados.
      const parserFile = model?.fileChanges.find(
        (f) => f.relativePath === 'src/parser.ts',
      );
      const readmeFile = model?.fileChanges.find(
        (f) => f.relativePath === 'README.md',
      );
      expect(parserFile?.source).toBe('harness');
      expect(parserFile?.agentId).toBe(convId);
      expect(parserFile?.isExternalPath).toBe(false);
      expect(readmeFile?.source).toBe('filesystem');
      expect(readmeFile?.agentId).toBeUndefined();

      // Sessao concluida preserva grafo com isActive=false.
      const completedSession: SessionRecord = {
        ...(model?.session as SessionRecord),
        status: 'completed',
      };
      const completedModel = projectSessionGraph({
        projectId: project.id,
        projectRootPath: project.rootPath,
        session: completedSession,
        sessionEvents: persistence.events.query({
          projectId: project.id,
          sessionId: convId,
          limit: 500,
        }),
      });
      expect(completedModel.state).toBe('completed');
      expect(completedModel.actors.every((a) => !a.isActive)).toBe(true);
      expect(completedModel.edges.every((e) => !e.isActive)).toBe(true);
    } finally {
      persistence.close();
    }
  });

  it('sinaliza motivos de dados incompletos para sessao observedLate e isTruncated', () => {
    const session: SessionRecord = {
      id: 'sess-late',
      projectId: 'p1',
      harness: 'antigravity',
      status: 'running',
      observedLate: true,
      firstEventAt: '2026-12-18T10:00:00.000Z',
      lastEventAt: '2026-12-18T10:00:05.000Z',
      eventCount: 1,
      createdAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T10:00:05.000Z',
    };

    const model = projectSessionGraph({
      projectId: 'p1',
      session,
      sessionEvents: [],
      isTruncated: true,
    });

    expect(model.incompleteDataReasons.length).toBeGreaterThanOrEqual(2);
    expect(
      model.incompleteDataReasons.some((r) =>
        r.includes('observada tardiamente'),
      ),
    ).toBe(true);
    expect(model.incompleteDataReasons.some((r) => r.includes('5.000'))).toBe(
      true,
    );
  });

  it('normaliza caminhos relativos POSIX e Windows com deteccao de caminho externo', () => {
    expect(
      normalizeProjectRelativePath('C:\\dev\\repo\\src\\a.ts', 'c:\\dev\\repo'),
    ).toEqual({ relativePath: 'src/a.ts', isExternalPath: false });
    expect(
      normalizeProjectRelativePath('/etc/passwd', '/workspace/repo'),
    ).toEqual({ relativePath: '/etc/passwd', isExternalPath: true });
    expect(
      normalizeProjectRelativePath('../outside.ts', '/workspace/repo'),
    ).toEqual({ relativePath: '../outside.ts', isExternalPath: true });
  });

  it('retorna os eventos file.modified mais recentes acima de 200 e evita self-loop em mensagem outbound sem toAgentId', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'many-files', rootPath: '/workspace/many' });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);

      ingest.execute([
        {
          nativeId: 'sess-start-1',
          source: { harness: 'antigravity', adapterVersion: '0.2.0' },
          projectId: project.id,
          sessionId: 'sess-1',
          occurredAt: '2026-12-18T10:00:00.000Z',
          receivedAt: '2026-12-18T10:00:00.000Z',
          actor: { id: 'sess-1', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        {
          nativeId: 'msg-out-no-to',
          source: { harness: 'antigravity', adapterVersion: '0.2.0' },
          projectId: project.id,
          sessionId: 'sess-1',
          occurredAt: '2026-12-18T10:00:01.000Z',
          receivedAt: '2026-12-18T10:00:01.000Z',
          actor: { id: 'sess-1', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          data: {
            direction: 'outbound',
            visibility: 'summary',
            summary: 'Pronto.',
          },
          fidelity: 'native',
        },
      ]);

      const batch = Array.from({ length: 210 }, (_, idx) => ({
        nativeId: `f-mod-${idx}`,
        source: { harness: 'filesystem' as const, adapterVersion: '0.1.0' },
        projectId: project.id,
        occurredAt: new Date(
          Date.parse('2026-12-18T10:01:00.000Z') + idx * 1000,
        ).toISOString(),
        receivedAt: '2026-12-18T10:10:00.000Z',
        type: CANONICAL_EVENT_TYPES.FILE_MODIFIED,
        data: {
          path: `src/file-${idx}.ts`,
          change: 'modified',
          source: 'filesystem',
        },
        fidelity: 'native' as const,
      }));
      ingest.execute(batch);

      const model = new GetSessionGraphUseCase(persistence).execute({
        projectId: project.id,
        sessionId: 'sess-1',
      });
      expect(model).not.toBeNull();
      expect(
        model?.fileChanges.some((f) => f.relativePath === 'src/file-209.ts'),
      ).toBe(true);
      expect(
        model?.fileChanges.some((f) => f.relativePath === 'src/file-0.ts'),
      ).toBe(false);
      // Outbound sem toAgentId do agente principal vai para 'user' (sem self-loop).
      expect(
        model?.edges.some(
          (e) => e.fromNodeId === 'sess-1' && e.toNodeId === 'user',
        ),
      ).toBe(true);
    } finally {
      persistence.close();
    }
  });

  it('cobre A-06, M-02 e M-05: normalizeProjectRelativePath (../, drive, \\\\?\\, UNC), Z vs .500Z, tools concorrentes, self-loop e metadata', () => {
    // M-02
    expect(
      normalizeProjectRelativePath(
        'C:\\repo\\sub\\..\\..\\outside.txt',
        'C:\\repo',
      ),
    ).toEqual({ relativePath: 'C:/outside.txt', isExternalPath: true });
    expect(
      normalizeProjectRelativePath('\\\\?\\C:\\repo\\src\\a.ts', 'C:\\repo'),
    ).toEqual({ relativePath: 'src/a.ts', isExternalPath: false });
    expect(normalizeProjectRelativePath('C:\\proj\\index.ts', 'C:\\')).toEqual({
      relativePath: 'proj/index.ts',
      isExternalPath: false,
    });
    expect(
      normalizeProjectRelativePath(
        '\\\\SERVER\\Share\\app\\file.ts',
        '\\\\server\\share\\app',
      ),
    ).toEqual({ relativePath: 'file.ts', isExternalPath: false });
    expect(
      normalizeProjectRelativePath(
        '\\\\?\\UNC\\server\\share\\app\\file.ts',
        '\\\\server\\share\\app',
      ),
    ).toEqual({ relativePath: 'file.ts', isExternalPath: false });

    // A-06 + M-05
    const session: SessionRecord = {
      id: 'root',
      projectId: 'p1',
      harness: 'antigravity',
      status: 'running',
      observedLate: false,
      firstEventAt: '2026-12-19T10:00:00.000Z',
      lastEventAt: '2026-12-19T10:00:10.000Z',
      eventCount: 6,
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:10.000Z',
    };
    const mk = (
      rowSeq: number,
      id: string,
      occurredAt: string,
      type: string,
      data: Record<string, unknown>,
      actor?: {
        id?: string;
        kind: 'user' | 'agent' | 'subagent' | 'system' | 'unknown';
      },
      correlationId?: string,
    ): PersistedEvent => ({
      rowSeq,
      dedupKey: id,
      event: {
        id,
        schemaVersion: 1,
        source: { harness: 'antigravity', adapterVersion: '0.2.0' },
        projectId: 'p1',
        sessionId: 'root',
        occurredAt,
        receivedAt: occurredAt,
        ...(actor ? { actor } : {}),
        ...(correlationId ? { correlationId } : {}),
        type,
        data,
        fidelity: 'native',
      },
    });

    const graph = projectSessionGraph({
      projectId: 'p1',
      session,
      rootActorId: 'root',
      sessionEvents: [
        // Self-loop delegation deve ser ignorada e nunca setar parentAgentId no root.
        mk(
          1,
          'e1',
          '2026-12-19T10:00:01Z',
          CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          {
            fromAgentId: 'root',
            toAgentId: 'root',
          },
        ),
        // PHASE_CHANGED com actorKind='system' nao cria no 'agent' bogus.
        mk(
          2,
          'e2',
          '2026-12-19T10:00:02Z',
          CANONICAL_EVENT_TYPES.PHASE_CHANGED,
          { phase: 'waiting' },
          { id: 'sys-daemon', kind: 'system' },
        ),
        // Inbound de subagente sem fromAgentId atribui a sub-1 (nao 'user').
        mk(
          3,
          'e3',
          '2026-12-19T10:00:03Z',
          CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          { direction: 'inbound', visibility: 'metadata-only' },
          { id: 'sub-1', kind: 'subagent' },
        ),
        // Duas chamadas paralelas: call-a segue running (04Z), call-b concluiu (05.500Z) e traz metadata.
        mk(
          4,
          'e4',
          '2026-12-19T10:00:04Z',
          CANONICAL_EVENT_TYPES.TOOL_STARTED,
          {
            invocationId: 'call-a',
            toolName: 'run_command',
            status: 'running',
            startedAt: '2026-12-19T10:00:04Z',
          },
          { id: 'root', kind: 'agent' },
          'call-a',
        ),
        mk(
          5,
          'e5',
          '2026-12-19T10:00:04.500Z',
          CANONICAL_EVENT_TYPES.TOOL_STARTED,
          {
            invocationId: 'call-b',
            toolName: 'unknown_tool',
            status: 'running',
            startedAt: '2026-12-19T10:00:04.500Z',
          },
          { id: 'root', kind: 'agent' },
          'call-b',
        ),
        mk(
          6,
          'e6',
          '2026-12-19T10:00:05.500Z',
          CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
          {
            invocationId: 'call-b',
            toolName: 'run_command',
            status: 'succeeded',
            completedAt: '2026-12-19T10:00:05.500Z',
            input: { CommandLine: 'npm test' },
          },
          { id: 'root', kind: 'agent' },
          'call-b',
        ),
      ],
    });

    const rootActor = graph.actors.find((a) => a.id === 'root');
    expect(rootActor?.parentAgentId).toBeUndefined();
    expect(graph.actors.some((a) => a.id === 'sys-daemon')).toBe(false);
    expect(graph.messages.some((m) => m.fromNodeId === 'sub-1')).toBe(true);
    const runTool = graph.tools.find((t) => t.toolName === 'run_command');
    expect(runTool?.latestStatus).toBe('running');
    expect(runTool?.runningCount).toBe(1);
    const completedCallB = runTool?.invocations.find((i) => i.id === 'call-b');
    expect(completedCallB?.commandLine).toBe('npm test');
  });

  it('M-04: sessao com >5.000 eventos carrega os mais recentes preservando titulo e subagente ativo', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);
    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'big', rootPath: '/repo/big' });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const src = { harness: 'antigravity' as const, adapterVersion: '0.2.0' };
      const baseMs = Date.parse('2026-12-19T00:00:00.000Z');

      const events: Record<string, unknown>[] = [
        {
          nativeId: 'big:p0',
          source: src,
          projectId: project.id,
          sessionId: 'big-sess',
          occurredAt: new Date(baseMs).toISOString(),
          receivedAt: new Date(baseMs).toISOString(),
          sequence: 0,
          actor: { kind: 'user' as const },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            visibility: 'summary',
            summary: 'Prompt Inicial Big',
          },
          fidelity: 'native' as const,
        },
        {
          nativeId: 'big:del',
          source: src,
          projectId: project.id,
          sessionId: 'big-sess',
          occurredAt: new Date(baseMs + 1_000).toISOString(),
          receivedAt: new Date(baseMs + 1_000).toISOString(),
          sequence: 1,
          actor: { id: 'big-sess', kind: 'agent' as const },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: 'big-sess',
            toAgentId: 'big-sub',
            role: 'worker',
          },
          fidelity: 'native' as const,
        },
        {
          nativeId: 'sub:start',
          source: src,
          projectId: project.id,
          sessionId: 'big-sub',
          occurredAt: new Date(baseMs + 1_500).toISOString(),
          receivedAt: new Date(baseMs + 1_500).toISOString(),
          actor: { id: 'big-sub', kind: 'agent' as const },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native' as const,
        },
      ];
      for (let i = 0; i < 5_020; i += 1) {
        const at = new Date(baseMs + 2_000 + i * 100).toISOString();
        events.push({
          nativeId: `big:ev:${i}`,
          source: src,
          projectId: project.id,
          sessionId: 'big-sess',
          occurredAt: at,
          receivedAt: at,
          sequence: 2 + i,
          actor: { id: 'big-sess', kind: 'agent' as const },
          type: CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
          data: {
            invocationId: `inv-${i}`,
            toolName: `tool_${i}`,
            status: 'succeeded',
          },
          fidelity: 'native' as const,
        });
      }
      ingest.execute(events);

      const model = new GetSessionGraphUseCase(persistence).execute({
        projectId: project.id,
        sessionId: 'big-sess',
      });
      expect(model?.isTruncated).toBe(true);
      expect(model?.session?.status).toBe('running');
      expect(model?.tools.some((t) => t.toolName === 'tool_5019')).toBe(true);
      expect(model?.tools.some((t) => t.toolName === 'tool_0')).toBe(false);
    } finally {
      persistence.close();
    }
  });
});

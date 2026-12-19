import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ABANDONED_SESSION_IDLE_MS,
  AntigravityAdapter,
  FINISHED_TURN_IDLE_MS,
} from '../../src/adapters/harness/antigravity/antigravity-adapter';
import { parseAntigravityHookRecord } from '../../src/adapters/harness/antigravity/hook-parser';
import { projectSessionGraph } from '../../src/core/domain/session-graph';
import {
  deriveSessionTitleFromPrompt,
  formatTurnSessionId,
  parseTurnSessionId,
} from '../../src/core/domain/session-turns';
import { CANONICAL_EVENT_TYPES } from '../../src/core/events';
import { GetSessionGraphUseCase } from '../../src/core/use-cases/get-session-graph';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import {
  ListSessionsUseCase,
  loadSessionDelegations,
  QueryEventsUseCase,
} from '../../src/core/use-cases/query-events';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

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

describe('session-turns (escopo de agentes por prompt, titulos e ocultacao de subagentes)', () => {
  it('deriva titulo limpo a partir do prompt e faz round-trip seguro de turnSessionId', () => {
    expect(
      deriveSessionTitleFromPrompt(
        '<USER_REQUEST>\n# Corrigir diff nos arquivos alterados\nDetalhes extras\n</USER_REQUEST>\n<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>',
      ),
    ).toBe('Corrigir diff nos arquivos alterados Detalhes extras');

    const longPrompt =
      'Você atuará na coordenação e execução de melhorias na visualização em grafo deste projeto usando a especificação técnica';
    const truncated = deriveSessionTitleFromPrompt(longPrompt, 50);
    expect(truncated).toBeDefined();
    expect((truncated ?? '').length).toBeLessThanOrEqual(51);
    expect(truncated?.endsWith('…')).toBe(true);

    expect(
      deriveSessionTitleFromPrompt(
        '<ADDITIONAL_METADATA>only metadata</ADDITIONAL_METADATA>',
      ),
    ).toBeUndefined();

    const encoded = formatTurnSessionId('conv-1', 'evt-99');
    expect(parseTurnSessionId(encoded)).toEqual({
      baseSessionId: 'conv-1',
      turnEventId: 'evt-99',
    });
    expect(parseTurnSessionId('conv-1')).toBeNull();
    expect(parseTurnSessionId('::turn::evt-1')).toBeNull();
    expect(parseTurnSessionId('conv-1::turn::')).toBeNull();
    expect(parseTurnSessionId('a::turn::b::turn::c')).toBeNull();
  });

  it('separa cada prompt em sessao propria com titulo do prompt, isola agentes por contexto e oculta subagentes soltos', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'AgentControl', rootPath: '/workspace/agent-control' });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);

      const mainConv = '300415e5-bff1-4b53-9bbe-10d3df15d7a7';
      const phase0Sub = 'ac035ef5-25dd-4e6a-ae19-0b948c9756c3';
      const diffSub = '15dc18ed-a62a-4f63-805b-09b81ca76578';
      const orphanSub = '7103b534-faae-4e58-a3c1-aecc11c214b7';
      const emptyStub = 'c89a7636-f2b2-468b-b3bb-c4c8fad16ad6';
      const lateSession = '55555555-5555-4555-8555-555555555555';
      const singleConv = '99999999-9999-4999-8999-999999999999';

      const baseSource = {
        harness: 'antigravity' as const,
        adapterVersion: '0.2.0',
        originalEventType: 'transcript:USER_EXPLICIT:USER_INPUT',
      };

      ingest.execute([
        // Conversa principal com 2 prompts distintos (e um envio duplicado consecutivo no prompt 1).
        {
          nativeId: 'main:start',
          source: baseSource,
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T02:09:53.000Z',
          receivedAt: '2026-12-19T02:09:53.000Z',
          sequence: 0,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        {
          nativeId: 'main:prompt-1',
          source: baseSource,
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T02:09:53.000Z',
          receivedAt: '2026-12-19T02:09:53.000Z',
          sequence: 0,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: mainConv,
            visibility: 'full',
            content:
              '<USER_REQUEST>\nExecutar Fase 0 de diagnostico do grafo\n</USER_REQUEST>',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'main:prompt-1-dup',
          source: baseSource,
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T02:09:55.000Z',
          receivedAt: '2026-12-19T02:09:55.000Z',
          sequence: 1,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: mainConv,
            visibility: 'full',
            content:
              '<USER_REQUEST>\nExecutar Fase 0 de diagnostico do grafo\n</USER_REQUEST>',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'main:del-phase0',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:GENERIC',
          },
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T02:11:45.000Z',
          receivedAt: '2026-12-19T02:11:45.000Z',
          sequence: 10,
          actor: { id: mainConv, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: mainConv,
            toAgentId: phase0Sub,
            role: 'Phase 0 Graph Architect',
            typeName: 'phase0-graph-architect',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'main:start-phase0',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:GENERIC',
          },
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T02:11:45.000Z',
          receivedAt: '2026-12-19T02:11:45.000Z',
          sequence: 10,
          actor: {
            id: phase0Sub,
            label: 'Phase 0 Graph Architect',
            kind: 'subagent',
          },
          type: CANONICAL_EVENT_TYPES.AGENT_STARTED,
          data: { parentAgentId: mainConv, role: 'Phase 0 Graph Architect' },
          fidelity: 'native',
        },
        // Prompt 2 bem depois: usa apenas Diff Inspector Code Reviewer (NAO usa Phase 0).
        {
          nativeId: 'main:prompt-2',
          source: baseSource,
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T04:57:32.000Z',
          receivedAt: '2026-12-19T04:57:32.000Z',
          sequence: 50,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: mainConv,
            visibility: 'full',
            content: 'mesmo em arquivos que foram alterados mostram sem diff',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'main:tool-p2',
          source: { ...baseSource, originalEventType: 'hook:PreToolUse' },
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T04:58:00.000Z',
          receivedAt: '2026-12-19T04:58:00.000Z',
          sequence: 1,
          actor: { id: mainConv, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId: 'inv-p2',
            toolName: 'read_file',
            status: 'running',
            startedAt: '2026-12-19T04:58:00.000Z',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'main:del-diff',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:GENERIC',
          },
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T05:07:25.000Z',
          receivedAt: '2026-12-19T05:07:25.000Z',
          sequence: 60,
          actor: { id: mainConv, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: mainConv,
            toAgentId: diffSub,
            role: 'Diff Inspector Code Reviewer',
            typeName: 'code-reviewer',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'main:start-diff',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:GENERIC',
          },
          projectId: project.id,
          sessionId: mainConv,
          occurredAt: '2026-12-19T05:07:25.000Z',
          receivedAt: '2026-12-19T05:07:25.000Z',
          sequence: 60,
          actor: {
            id: diffSub,
            label: 'Diff Inspector Code Reviewer',
            kind: 'subagent',
          },
          type: CANONICAL_EVENT_TYPES.AGENT_STARTED,
          data: {
            parentAgentId: mainConv,
            role: 'Diff Inspector Code Reviewer',
          },
          fidelity: 'native',
        },
        // Sessoes filhas de subagentes delegados (devem ser ocultadas da lista lateral).
        {
          nativeId: 'sub:phase0-start',
          source: { ...baseSource, originalEventType: 'hook:SessionStart' },
          projectId: project.id,
          sessionId: phase0Sub,
          occurredAt: '2026-12-19T02:11:46.000Z',
          receivedAt: '2026-12-19T02:11:46.000Z',
          actor: { id: phase0Sub, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        {
          nativeId: 'sub:phase0-stop',
          source: { ...baseSource, originalEventType: 'hook:Stop' },
          projectId: project.id,
          sessionId: phase0Sub,
          occurredAt: '2026-12-19T02:19:00.000Z',
          receivedAt: '2026-12-19T02:19:00.000Z',
          actor: { id: phase0Sub, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: { terminationReason: 'NO_TOOL_CALL', fullyIdle: true },
          fidelity: 'native',
        },
        {
          nativeId: 'sub:diff-start',
          source: { ...baseSource, originalEventType: 'hook:SessionStart' },
          projectId: project.id,
          sessionId: diffSub,
          occurredAt: '2026-12-19T05:07:26.000Z',
          receivedAt: '2026-12-19T05:07:26.000Z',
          actor: { id: diffSub, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        // Subagente orfao cujo pai nao esta no banco (inicia com SYSTEM_MESSAGE de subagent).
        {
          nativeId: 'orphan:sys',
          source: {
            ...baseSource,
            originalEventType: 'transcript:SYSTEM:SYSTEM_MESSAGE',
          },
          projectId: project.id,
          sessionId: orphanSub,
          occurredAt: '2026-12-18T06:00:00.000Z',
          receivedAt: '2026-12-18T06:00:00.000Z',
          actor: {
            id: '53b5461d-6f9d-44ee-a47d-e35fc1f96f83',
            kind: 'subagent',
          },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: '53b5461d-6f9d-44ee-a47d-e35fc1f96f83',
            toAgentId: orphanSub,
            visibility: 'summary',
            summary: 'Subagent task',
          },
          fidelity: 'native',
        },
        // Stub vazio apenas com diagnostico + Stop (deve ser ocultado).
        {
          nativeId: 'stub:pre',
          source: { ...baseSource, originalEventType: 'hook:PreInvocation' },
          projectId: project.id,
          sessionId: emptyStub,
          occurredAt: '2026-12-18T05:00:00.000Z',
          receivedAt: '2026-12-18T05:00:00.000Z',
          type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
          data: { hookEventName: 'PreInvocation' },
          fidelity: 'native',
        },
        {
          nativeId: 'stub:stop',
          source: { ...baseSource, originalEventType: 'hook:Stop' },
          projectId: project.id,
          sessionId: emptyStub,
          occurredAt: '2026-12-18T05:00:01.000Z',
          receivedAt: '2026-12-18T05:00:01.000Z',
          actor: { id: emptyStub, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: { terminationReason: 'NO_TOOL_CALL' },
          fidelity: 'native',
        },
        // Sessao observada tardiamente com atividade real de ferramenta (deve ser preservada).
        {
          nativeId: 'late:tool',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:PLANNER_RESPONSE',
          },
          projectId: project.id,
          sessionId: lateSession,
          occurredAt: '2026-12-18T04:00:00.000Z',
          receivedAt: '2026-12-18T04:00:00.000Z',
          actor: { id: lateSession, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId: 'late-inv',
            toolName: 'read_file',
            status: 'running',
            startedAt: '2026-12-18T04:00:00.000Z',
          },
          fidelity: 'native',
        },
        // Conversa de 1 unico prompt: mantem session.id original e deriva titulo.
        {
          nativeId: 'single:prompt',
          source: baseSource,
          projectId: project.id,
          sessionId: singleConv,
          occurredAt: '2026-12-18T03:00:00.000Z',
          receivedAt: '2026-12-18T03:00:00.000Z',
          sequence: 0,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: singleConv,
            visibility: 'full',
            content: 'Criar documentacao inicial do projeto',
          },
          fidelity: 'native',
        },
      ]);

      const listed = new ListSessionsUseCase(
        persistence.sessions,
        persistence.events,
      ).execute(project.id);

      // Subagentes delegados, subagente orfao e stub vazio NAO aparecem.
      const listedIds = listed.map((s) => s.id);
      expect(listedIds).not.toContain(phase0Sub);
      expect(listedIds).not.toContain(diffSub);
      expect(listedIds).not.toContain(orphanSub);
      expect(listedIds).not.toContain(emptyStub);

      // Devem restar: 2 turnos de mainConv + lateSession + singleConv = 4 sessoes.
      expect(listed).toHaveLength(4);
      // Mais recente primeiro: Prompt 2 -> Prompt 1 -> lateSession -> singleConv.
      expect(listed[0]?.title).toBe(
        'mesmo em arquivos que foram alterados mostram sem diff',
      );
      expect(listed[0]?.status).toBe('running');
      expect(listed[1]?.title).toBe('Executar Fase 0 de diagnostico do grafo');
      expect(listed[1]?.status).toBe('completed');
      expect(listed[2]?.id).toBe(lateSession);
      expect(listed[3]?.id).toBe(singleConv);
      expect(listed[3]?.title).toBe('Criar documentacao inicial do projeto');

      // Grafo do Prompt 2 (mais recente): contem APENAS Usuario, Agente principal e Diff Inspector (ZERO Phase 0!).
      const graphUseCase = new GetSessionGraphUseCase(persistence);
      const turn2Graph = graphUseCase.execute({
        projectId: project.id,
        sessionId: listed[0]?.id ?? '',
      });
      expect(turn2Graph).not.toBeNull();
      expect(turn2Graph?.session?.title).toBe(
        'mesmo em arquivos que foram alterados mostram sem diff',
      );
      const turn2ActorLabels = turn2Graph?.actors.map((a) => a.label) ?? [];
      expect(turn2ActorLabels).toContain('Usuário');
      expect(turn2ActorLabels).toContain('Agente principal');
      expect(turn2ActorLabels).toContain('Diff Inspector Code Reviewer');
      expect(turn2ActorLabels).not.toContain('Phase 0 Graph Architect');
      // Nao duplica o no raiz do agente principal.
      expect(turn2Graph?.actors.filter((a) => a.kind === 'agent')).toHaveLength(
        1,
      );

      // Grafo do Prompt 1: contem APENAS Usuario, Agente principal e Phase 0 (ZERO Diff Inspector!).
      const turn1Graph = graphUseCase.execute({
        projectId: project.id,
        sessionId: listed[1]?.id ?? '',
      });
      expect(turn1Graph).not.toBeNull();
      const turn1ActorLabels = turn1Graph?.actors.map((a) => a.label) ?? [];
      expect(turn1ActorLabels).toContain('Phase 0 Graph Architect');
      expect(turn1ActorLabels).not.toContain('Diff Inspector Code Reviewer');

      // QueryEventsUseCase com turnSessionId filtra apenas eventos do turno 2.
      const turn2Events = new QueryEventsUseCase(persistence.events).execute({
        projectId: project.id,
        sessionId: listed[0]?.id ?? '',
        limit: 50,
      });
      expect(
        turn2Events.some(
          (e) =>
            e.event.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED &&
            e.event.data.toAgentId === diffSub,
        ),
      ).toBe(true);
      expect(
        turn2Events.some(
          (e) =>
            e.event.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED &&
            e.event.data.toAgentId === phase0Sub,
        ),
      ).toBe(false);
    } finally {
      persistence.close();
    }
  });

  it('AntigravityAdapter grava titulo do prompt em detailed/diagnostic, omite em essential e faz backfill de sessoes historicas', () => {
    const root = makeTempDir('ac-ag-title-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    mkdirSync(projectDir, { recursive: true });

    const convId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const logsDir = join(
      geminiHome,
      'antigravity',
      'brain',
      convId,
      '.system_generated',
      'logs',
    );
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(
      join(logsDir, 'transcript.jsonl'),
      `${JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: '2026-12-19T01:00:00Z',
        content: `<USER_REQUEST>\nAjustar grafo para ${projectDir.replace(/\\/g, '/')}\n</USER_REQUEST>`,
      })}\n`,
      'utf8',
    );

    const persistence = new SqlitePersistence(join(dataDir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
      });

      // Perfil essential: NAO grava texto de prompt em sessions.title na ingestao.
      adapter.applyConfiguration({
        project,
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        authorized: true,
      });
      adapter.syncProject(project);
      expect(persistence.sessions.findById(convId)?.title).toBeUndefined();

      // Segunda conversa em perfil detailed: persiste titulo limpo derivado do prompt.
      const convDetailed = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const detailedLogsDir = join(
        geminiHome,
        'antigravity',
        'brain',
        convDetailed,
        '.system_generated',
        'logs',
      );
      mkdirSync(detailedLogsDir, { recursive: true });
      writeFileSync(
        join(detailedLogsDir, 'transcript.jsonl'),
        `${JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-19T01:05:00Z',
          content: `<USER_REQUEST>\nAjustar grafo para ${projectDir.replace(/\\/g, '/')}\n</USER_REQUEST>`,
        })}\n`,
        'utf8',
      );

      adapter.applyConfiguration({
        project,
        detailProfile: 'detailed',
        enableDiagnosticRule: false,
        authorized: true,
      });
      adapter.syncProject(project);

      const session = persistence.sessions.findById(convDetailed);
      expect(session?.title).toContain('Ajustar grafo para');
      expect(session?.title).not.toContain('<USER_REQUEST>');

      // Simula sessao historica sem titulo + downgrade para essential -> backfill NAO deve gravar titulo.
      if (session) {
        const { title: _old, ...withoutTitle } = session;
        persistence.sessions.save(withoutTitle);
      }
      adapter.applyConfiguration({
        project,
        detailProfile: 'essential',
        enableDiagnosticRule: false,
        authorized: true,
      });
      adapter.syncProject(project);
      expect(
        persistence.sessions.findById(convDetailed)?.title,
      ).toBeUndefined();

      // Upgrade para diagnostic -> backfill restaura o titulo a partir do prompt persistido.
      adapter.applyConfiguration({
        project,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: false,
        authorized: true,
      });
      adapter.syncProject(project);
      expect(persistence.sessions.findById(convDetailed)?.title).toContain(
        'Ajustar grafo para',
      );
    } finally {
      persistence.close();
    }
  });

  it('respeita colisao de mesmo segundo, prefixo igual >64 chars, paginacao na fronteira, knownSubagentLabels e sessao tardia com retorno de subagente', () => {
    const persistence = new SqlitePersistence(':memory:');
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'EdgeCases', rootPath: '/workspace/edge-cases' });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const convId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const reusedSubId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
      const lateWithSubReply = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
      const baseSource = {
        harness: 'antigravity' as const,
        adapterVersion: '0.2.0',
        originalEventType: 'transcript:USER_EXPLICIT:USER_INPUT',
      };

      const sharedPrefix =
        'Por favor analise cuidadosamente todos os detalhes arquiteturais do modulo de sessoes';
      const prompt1Text = `${sharedPrefix} — parte A`;
      const prompt2Text = `${sharedPrefix} — parte B`;

      const boundaryTs = '2026-12-19T10:00:05.000Z';
      const boundaryEvents = Array.from({ length: 25 }, (_, i) => ({
        nativeId: `edge:t1-boundary-${i}`,
        source: {
          ...baseSource,
          originalEventType: 'transcript:MODEL:GENERIC',
        },
        projectId: project.id,
        sessionId: convId,
        occurredAt: boundaryTs,
        receivedAt: boundaryTs,
        sequence: 2 + i,
        actor: { id: convId, kind: 'agent' as const },
        type: CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
        data: {
          invocationId: `inv-b-${i}`,
          toolName: 'read_file',
          status: 'succeeded',
          completedAt: boundaryTs,
        },
        fidelity: 'native' as const,
      }));

      ingest.execute([
        {
          nativeId: 'edge:p1',
          source: baseSource,
          projectId: project.id,
          sessionId: convId,
          occurredAt: '2026-12-19T10:00:00.000Z',
          receivedAt: '2026-12-19T10:00:00.000Z',
          sequence: 0,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: convId,
            visibility: 'full',
            content: prompt1Text,
          },
          fidelity: 'native',
        },
        {
          nativeId: 'edge:del-reused',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:GENERIC',
          },
          projectId: project.id,
          sessionId: convId,
          occurredAt: '2026-12-19T10:00:01.000Z',
          receivedAt: '2026-12-19T10:00:01.000Z',
          sequence: 1,
          actor: { id: convId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: convId,
            toAgentId: reusedSubId,
            role: 'Browser QA Agent',
            typeName: 'browser',
          },
          fidelity: 'native',
        },
        // 25 eventos no mesmo segundo da fronteira (sequence 2..26) + SESSION_FAILED em sequence 27.
        ...boundaryEvents,
        {
          nativeId: 'edge:t1-failed-same-sec',
          source: { ...baseSource, originalEventType: 'hook:Stop' },
          projectId: project.id,
          sessionId: convId,
          occurredAt: boundaryTs,
          receivedAt: boundaryTs,
          sequence: 27,
          actor: { id: convId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_FAILED,
          data: { terminationReason: 'ERROR' },
          fidelity: 'native',
        },
        // Prompt 2 no MESMO segundo (sequence 28) com MESMO prefixo >64 chars, seguido de mensagem para subagente reutilizado.
        {
          nativeId: 'edge:p2',
          source: baseSource,
          projectId: project.id,
          sessionId: convId,
          occurredAt: boundaryTs,
          receivedAt: boundaryTs,
          sequence: 28,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: convId,
            visibility: 'full',
            content: prompt2Text,
          },
          fidelity: 'native',
        },
        {
          nativeId: 'edge:p2-msg-reused',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:PLANNER_RESPONSE',
          },
          projectId: project.id,
          sessionId: convId,
          occurredAt: '2026-12-19T10:00:06.000Z',
          receivedAt: '2026-12-19T10:00:06.000Z',
          sequence: 29,
          actor: { id: convId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          data: {
            direction: 'outbound',
            fromAgentId: convId,
            toAgentId: reusedSubId,
            visibility: 'full',
            content: 'Continue validation in the same browser tab.',
          },
          fidelity: 'native',
        },
        // Prompt 3 com o MESMO texto do Prompt 2, mas apos atividade intermediaria -> NAO deve coalescer!
        {
          nativeId: 'edge:p3-same-text-after-activity',
          source: baseSource,
          projectId: project.id,
          sessionId: convId,
          occurredAt: '2026-12-19T10:00:10.000Z',
          receivedAt: '2026-12-19T10:00:10.000Z',
          sequence: 30,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: convId,
            visibility: 'full',
            content: prompt2Text,
          },
          fidelity: 'native',
        },
        // Sessao principal observada tardiamente (sem prompt inicial, inicia com ferramenta e depois recebe retorno de subagente).
        {
          nativeId: 'late-sub:tool',
          source: {
            ...baseSource,
            originalEventType: 'transcript:MODEL:PLANNER_RESPONSE',
          },
          projectId: project.id,
          sessionId: lateWithSubReply,
          occurredAt: '2026-12-19T09:00:00.000Z',
          receivedAt: '2026-12-19T09:00:00.000Z',
          sequence: 10,
          actor: { id: lateWithSubReply, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId: 'late-sub-tool',
            toolName: 'read_file',
            status: 'running',
            startedAt: '2026-12-19T09:00:00.000Z',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'late-sub:reply',
          source: {
            ...baseSource,
            originalEventType: 'transcript:SYSTEM:SYSTEM_MESSAGE',
          },
          projectId: project.id,
          sessionId: lateWithSubReply,
          occurredAt: '2026-12-19T09:00:05.000Z',
          receivedAt: '2026-12-19T09:00:05.000Z',
          sequence: 11,
          actor: { id: reusedSubId, kind: 'subagent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: reusedSubId,
            toAgentId: lateWithSubReply,
            visibility: 'summary',
            summary: 'Subagent finished.',
          },
          fidelity: 'native',
        },
      ]);

      const listed = new ListSessionsUseCase(
        persistence.sessions,
        persistence.events,
      ).execute(project.id);

      // 3 turnos distintos de convId (NAO coalesceu prefixo >64 chars nem prompt igual com atividade entre eles)
      // + 1 sessao tardia com retorno de subagente preservada = 4 sessoes.
      const convTurns = listed.filter(
        (s) => parseTurnSessionId(s.id)?.baseSessionId === convId,
      );
      expect(convTurns).toHaveLength(3);
      expect(listed.some((s) => s.id === lateWithSubReply)).toBe(true);

      // Turno 1 ficou failed pelo SESSION_FAILED em sequence 27; Turno 2 (sequence 28 no mesmo segundo) ficou completed!
      const [turn3, turn2, turn1] = convTurns;
      expect(turn1?.status).toBe('failed');
      expect(turn2?.status).toBe('completed');
      expect(turn3?.status).toBe('running');

      // Grafo do Turno 2 restaura label 'Browser QA Agent' via knownSubagentLabels sem vazar eventos do Turno 1.
      const graphUseCase = new GetSessionGraphUseCase(persistence);
      const turn2Graph = graphUseCase.execute({
        projectId: project.id,
        sessionId: turn2?.id ?? '',
      });
      expect(turn2Graph).not.toBeNull();
      const reusedActor = turn2Graph?.actors.find((a) => a.id === reusedSubId);
      expect(reusedActor?.label).toBe('Browser QA Agent');
      expect(reusedActor?.sublabel).toBe('browser');
      expect(turn2Graph?.tools).toHaveLength(0);

      // QueryEventsUseCase no Turno 2 mesmo com >20 eventos do Turno 1 no mesmo segundo da fronteira:
      const queryUseCase = new QueryEventsUseCase(persistence.events);
      const t2Asc = queryUseCase.execute({
        projectId: project.id,
        sessionId: turn2?.id ?? '',
        order: 'asc',
        limit: 5,
      });
      expect(t2Asc).toHaveLength(2);
      expect(t2Asc[0]?.event.sequence).toBe(28);
      expect(t2Asc[1]?.event.sequence).toBe(29);

      const t2Desc = queryUseCase.execute({
        projectId: project.id,
        sessionId: turn2?.id ?? '',
        order: 'desc',
        limit: 1,
      });
      expect(t2Desc).toHaveLength(1);
      expect(t2Desc[0]?.event.sequence).toBe(29);

      // Paginacao incremental via afterRowSeq no Turno 2 atravessa os 25 eventos do Turno 1 na borda.
      const t2After0 = queryUseCase.execute({
        projectId: project.id,
        sessionId: turn2?.id ?? '',
        afterRowSeq: 0,
        limit: 1,
      });
      expect(t2After0).toHaveLength(1);
      expect(t2After0[0]?.event.sequence).toBe(28);

      const t2NextPage = queryUseCase.execute({
        projectId: project.id,
        sessionId: turn2?.id ?? '',
        afterRowSeq: t2After0[0]?.rowSeq,
        limit: 1,
      });
      expect(t2NextPage).toHaveLength(1);
      expect(t2NextPage[0]?.event.sequence).toBe(29);

      // Recorte temporal mais restrito (intersecao) nao e sobrescrito.
      const t2Strict = queryUseCase.execute({
        projectId: project.id,
        sessionId: turn2?.id ?? '',
        fromOccurredAt: '2026-12-19T10:00:06.000Z',
        toOccurredAt: '2026-12-19T10:00:06.000Z',
        limit: 10,
      });
      expect(t2Strict).toHaveLength(1);
      expect(t2Strict[0]?.event.sequence).toBe(29);

      // Intersecao vazia retorna [].
      const t2Empty = queryUseCase.execute({
        projectId: project.id,
        sessionId: turn2?.id ?? '',
        fromOccurredAt: '2026-12-19T11:00:00.000Z',
        limit: 10,
      });
      expect(t2Empty).toEqual([]);
    } finally {
      persistence.close();
    }
  });

  it('trata hook Stop com fullyIdle=false como waiting, propaga subagente running ao pai e impede reconciliacao prematura do pai', () => {
    // 1. Contrato de parseAntigravityHookRecord para Stop waiting vs completed vs error.
    const hookCtx = {
      projectId: 'proj-1',
      sourcePath: '/tmp/hooks.jsonl',
      detailProfile: 'diagnostic' as const,
      receivedAt: '2026-12-19T05:32:17.687Z',
      lineNumber: 42,
    };

    const waitingStop = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T05:32:17.687Z',
        payload: {
          hookEventName: 'Stop',
          conversationId: 'parent-1',
          executionNum: 1,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: false,
          continuationActive: false,
        },
      },
      hookCtx,
    );
    expect(waitingStop.events).toHaveLength(1);
    expect(waitingStop.events[0]?.type).toBe(
      CANONICAL_EVENT_TYPES.PHASE_CHANGED,
    );
    expect(waitingStop.events[0]?.data.phase).toBe('waiting');

    const continuationStop = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T05:32:18.000Z',
        payload: {
          hookEventName: 'Stop',
          conversationId: 'parent-1',
          executionNum: 2,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: true,
        },
      },
      hookCtx,
    );
    expect(continuationStop.events[0]?.type).toBe(
      CANONICAL_EVENT_TYPES.PHASE_CHANGED,
    );
    expect(continuationStop.events[0]?.data.phase).toBe('waiting');

    const errorStop = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T05:32:19.000Z',
        payload: {
          hookEventName: 'Stop',
          conversationId: 'parent-1',
          executionNum: 3,
          terminationReason: 'ERROR',
          fullyIdle: false,
        },
      },
      hookCtx,
    );
    expect(errorStop.events[0]?.type).toBe(
      CANONICAL_EVENT_TYPES.SESSION_FAILED,
    );

    const idleStop = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T05:35:00.000Z',
        payload: {
          hookEventName: 'Stop',
          conversationId: 'parent-1',
          executionNum: 4,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
      },
      hookCtx,
    );
    expect(idleStop.events[0]?.type).toBe(
      CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
    );

    // 2. Propagacao de status vivo de subagente para sessao pai (lista + grafo + reconciliacao).
    const root = makeTempDir('ac-parent-wait-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    mkdirSync(projectDir, { recursive: true });

    const parentId = '300415e5-bff1-4b53-9bbe-10d3df15d7a7';
    const childId = '9903afb4-5557-4bd5-8449-d39d58d78b77';
    const parentLogs = join(
      geminiHome,
      'antigravity',
      'brain',
      parentId,
      '.system_generated',
      'logs',
    );
    const childLogs = join(
      geminiHome,
      'antigravity',
      'brain',
      childId,
      '.system_generated',
      'logs',
    );
    mkdirSync(parentLogs, { recursive: true });
    mkdirSync(childLogs, { recursive: true });

    const parentTranscript = join(parentLogs, 'transcript.jsonl');
    const childTranscript = join(childLogs, 'transcript.jsonl');

    // Pai terminou seu turno ha 4 minutos (acima de FINISHED_TURN_IDLE_MS = 2 min)
    // aguardando o subagente childId que ainda esta executando agora.
    const tStart = new Date('2026-12-19T05:30:00.000Z');
    const tNow = new Date(tStart.getTime() + FINISHED_TURN_IDLE_MS + 120_000);
    const projPosix = projectDir.replace(/\\/g, '/');

    writeFileSync(
      parentTranscript,
      `${[
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: tStart.toISOString(),
          content: `Revisar codigo em ${projPosix}`,
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-19T05:30:02.000Z',
          tool_calls: [
            {
              name: 'invoke_subagent',
              args: {
                TypeName: '"code-reviewer"',
                Role: '"Session Turns Code Reviewer"',
                Prompt: '"Auditar codigo"',
              },
            },
          ],
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-19T05:30:03.000Z',
          content: `Created At: 2026-12-19T05:30:02Z\nCompleted At: 2026-12-19T05:30:03Z\n{"conversationId":"${childId}"}`,
        }),
        JSON.stringify({
          step_index: 3,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-19T05:30:05.000Z',
          tool_calls: [],
        }),
      ].join('\n')}\n`,
      'utf8',
    );
    utimesSync(parentTranscript, tStart, tStart);

    // Subagente ainda ativo (mtime = tNow, executando ferramenta).
    writeFileSync(
      childTranscript,
      `${[
        JSON.stringify({
          step_index: 0,
          source: 'SYSTEM',
          type: 'SYSTEM_MESSAGE',
          status: 'DONE',
          created_at: '2026-12-19T05:30:03.000Z',
          content: `[Message] timestamp=2026-12-19T05:30:03Z sender=${parentId} priority=HIGH content=Auditar ${projPosix}`,
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tNow.getTime() - 5_000).toISOString(),
          tool_calls: [
            {
              name: 'read_file',
              args: { Path: `"${projPosix}/README.md"` },
            },
          ],
        }),
      ].join('\n')}\n`,
      'utf8',
    );
    utimesSync(childTranscript, tNow, tNow);

    const persistence = new SqlitePersistence(join(dataDir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
        now: () => tNow,
      });

      adapter.applyConfiguration({
        project,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: false,
        authorized: true,
      });

      adapter.syncProject(project);

      // Mesmo com o pai ocioso por >2min, NAO pode ser reconciliado como completed enquanto childId esta running!
      expect(persistence.sessions.findById(childId)?.status).toBe('running');
      expect(persistence.sessions.findById(parentId)?.status).toBe('running');

      // Mesmo se o pai tiver um SESSION_COMPLETED legado (ex.: Stop fullyIdle=false antigo),
      // ListSessionsUseCase e GetSessionGraphUseCase mantem pai ativo e em waiting enquanto childId roda!
      ingest.execute([
        {
          nativeId: 'legacy-stop-false',
          source: {
            harness: 'antigravity',
            adapterVersion: '0.2.0',
            originalEventType: 'hook:Stop',
          },
          projectId: project.id,
          sessionId: parentId,
          occurredAt: '2026-12-19T05:30:06.000Z',
          receivedAt: '2026-12-19T05:30:06.000Z',
          actor: { id: parentId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: { terminationReason: 'NO_TOOL_CALL', fullyIdle: false },
          fidelity: 'native',
        },
      ]);

      const listedWhileChildRuns = new ListSessionsUseCase(
        persistence.sessions,
        persistence.events,
      ).execute(project.id);
      expect(listedWhileChildRuns).toHaveLength(1);
      expect(listedWhileChildRuns[0]?.id).toBe(parentId);
      expect(listedWhileChildRuns[0]?.status).toBe('running');
      expect(listedWhileChildRuns[0]?.endedAt).toBeUndefined();

      const graphWhileChildRuns = new GetSessionGraphUseCase(
        persistence,
      ).execute({
        projectId: project.id,
        sessionId: parentId,
      });
      expect(graphWhileChildRuns?.state).toBe('active');
      expect(graphWhileChildRuns?.session?.status).toBe('running');
      const parentActor = graphWhileChildRuns?.actors.find(
        (a) => a.id === parentId,
      );
      const childActor = graphWhileChildRuns?.actors.find(
        (a) => a.id === childId,
      );
      expect(parentActor?.status).toBe('running');
      expect(parentActor?.phase).toBe('waiting');
      expect(childActor?.status).toBe('running');
      expect(childActor?.isActive).toBe(true);

      // Quando o subagente conclui, o grafo passa a refletir ambos como concluidos e sem phase waiting.
      ingest.execute([
        {
          nativeId: 'child-stop-true',
          source: {
            harness: 'antigravity',
            adapterVersion: '0.2.0',
            originalEventType: 'hook:Stop',
          },
          projectId: project.id,
          sessionId: childId,
          occurredAt: tNow.toISOString(),
          receivedAt: tNow.toISOString(),
          actor: { id: childId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: { terminationReason: 'NO_TOOL_CALL', fullyIdle: true },
          fidelity: 'native',
        },
      ]);

      const graphAfterChildDone = new GetSessionGraphUseCase(
        persistence,
      ).execute({
        projectId: project.id,
        sessionId: parentId,
      });
      expect(graphAfterChildDone?.state).toBe('completed');
      expect(
        graphAfterChildDone?.actors.find((a) => a.id === childId)?.status,
      ).toBe('completed');
      expect(
        graphAfterChildDone?.actors.find((a) => a.id === parentId)?.phase,
      ).toBeUndefined();
    } finally {
      persistence.close();
    }
  });

  it('cobre casos de borda: grafo de subagente/peer concluido, multi-turno consistente, cadeia pai->filho->neto, ciclos/self-loop, waiting pos-mtime e fallback >500 delegacoes', () => {
    // 1. Stop sem fullyIdle/continuationActive (undefined) emite SESSION_COMPLETED.
    const defaultStop = parseAntigravityHookRecord(
      {
        capturedAt: '2026-12-19T06:00:00.000Z',
        payload: {
          hookEventName: 'Stop',
          conversationId: 'parent-default',
          terminationReason: 'NO_TOOL_CALL',
        },
      },
      {
        projectId: 'proj-1',
        sourcePath: '/tmp/hooks.jsonl',
        detailProfile: 'diagnostic',
        receivedAt: '2026-12-19T06:00:00.000Z',
        lineNumber: 1,
      },
    );
    expect(defaultStop.events[0]?.type).toBe(
      CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
    );

    // 2. projectSessionGraph direto com session.status='completed' + filho 'running' mantem consistencia
    // em session.status, state, tools, edges e limpa phase='waiting' em TOOL_STARTED / AGENT_MESSAGE_SENT.
    const directGraph = projectSessionGraph({
      projectId: 'proj-1',
      session: {
        id: 'p-direct',
        projectId: 'proj-1',
        harness: 'antigravity',
        status: 'completed',
        endedAt: '2026-12-19T06:00:05.000Z',
        observedLate: false,
        firstEventAt: '2026-12-19T06:00:00.000Z',
        lastEventAt: '2026-12-19T06:00:05.000Z',
        eventCount: 4,
        createdAt: '2026-12-19T06:00:00.000Z',
        updatedAt: '2026-12-19T06:00:05.000Z',
      },
      childSessionStatuses: new Map([['sub-direct', 'running']]),
      sessionEvents: [
        {
          rowSeq: 1,
          dedupKey: 'd1',
          event: {
            id: 'e1',
            schemaVersion: 1,
            source: { harness: 'antigravity', adapterVersion: '0.2.0' },
            projectId: 'proj-1',
            sessionId: 'p-direct',
            occurredAt: '2026-12-19T06:00:01.000Z',
            receivedAt: '2026-12-19T06:00:01.000Z',
            actor: { id: 'p-direct', kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
            data: { phase: 'waiting' },
            fidelity: 'native',
          },
        },
        {
          rowSeq: 2,
          dedupKey: 'd2',
          event: {
            id: 'e2',
            schemaVersion: 1,
            source: { harness: 'antigravity', adapterVersion: '0.2.0' },
            projectId: 'proj-1',
            sessionId: 'p-direct',
            occurredAt: '2026-12-19T06:00:02.000Z',
            receivedAt: '2026-12-19T06:00:02.000Z',
            actor: { id: 'p-direct', kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
            data: {
              fromAgentId: 'p-direct',
              toAgentId: 'sub-direct',
              role: 'Worker',
            },
            fidelity: 'native',
          },
        },
        {
          rowSeq: 3,
          dedupKey: 'd3',
          event: {
            id: 'e3',
            schemaVersion: 1,
            source: { harness: 'antigravity', adapterVersion: '0.2.0' },
            projectId: 'proj-1',
            sessionId: 'p-direct',
            occurredAt: '2026-12-19T06:00:03.000Z',
            receivedAt: '2026-12-19T06:00:03.000Z',
            actor: { id: 'p-direct', kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
            data: {
              invocationId: 'inv-live',
              toolName: 'run_command',
              status: 'running',
            },
            fidelity: 'native',
          },
        },
      ],
    });
    expect(directGraph.state).toBe('active');
    expect(directGraph.session?.status).toBe('running');
    expect(directGraph.session?.endedAt).toBeUndefined();
    expect(directGraph.tools[0]?.latestStatus).toBe('running');
    expect(directGraph.edges[0]?.isActive).toBe(true);
    // TOOL_STARTED limpou `phase: 'waiting'` no agente pai.
    expect(
      directGraph.actors.find((a) => a.id === 'p-direct')?.phase,
    ).toBeUndefined();

    // Limpeza de phase='waiting' tambem via AGENT_MESSAGE_SENT.
    const msgClearsWaiting = projectSessionGraph({
      projectId: 'proj-1',
      session: {
        id: 'p-msg',
        projectId: 'proj-1',
        harness: 'antigravity',
        status: 'running',
        observedLate: false,
        firstEventAt: '2026-12-19T06:00:00.000Z',
        lastEventAt: '2026-12-19T06:00:02.000Z',
        eventCount: 2,
        createdAt: '2026-12-19T06:00:00.000Z',
        updatedAt: '2026-12-19T06:00:02.000Z',
      },
      sessionEvents: [
        {
          rowSeq: 1,
          dedupKey: 'm1',
          event: {
            id: 'em1',
            schemaVersion: 1,
            source: { harness: 'antigravity', adapterVersion: '0.2.0' },
            projectId: 'proj-1',
            sessionId: 'p-msg',
            occurredAt: '2026-12-19T06:00:01.000Z',
            receivedAt: '2026-12-19T06:00:01.000Z',
            actor: { id: 'p-msg', kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
            data: { phase: 'waiting' },
            fidelity: 'native',
          },
        },
        {
          rowSeq: 2,
          dedupKey: 'm2',
          event: {
            id: 'em2',
            schemaVersion: 1,
            source: { harness: 'antigravity', adapterVersion: '0.2.0' },
            projectId: 'proj-1',
            sessionId: 'p-msg',
            occurredAt: '2026-12-19T06:00:02.000Z',
            receivedAt: '2026-12-19T06:00:02.000Z',
            actor: { id: 'p-msg', kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
            data: {
              direction: 'outbound',
              fromAgentId: 'p-msg',
              toAgentId: 'user',
              visibility: 'summary',
              summary: 'Concluido.',
            },
            fidelity: 'native',
          },
        },
      ],
    });
    expect(
      msgClearsWaiting.actors.find((a) => a.id === 'p-msg')?.phase,
    ).toBeUndefined();

    // 3. Cenarios em SQLite real: subagente/peer concluido, multi-turno, 3 niveis, ciclo/self-loop e waiting pos-mtime.
    const root = makeTempDir('ac-edge-parent-sub-');
    const dataDir = join(root, 'data');
    const geminiHome = join(root, '.gemini');
    const projectDir = join(root, 'repo');
    mkdirSync(projectDir, { recursive: true });
    const projPosix = projectDir.replace(/\\/g, '/');

    const persistence = new SqlitePersistence(join(dataDir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: projectDir });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const src = { harness: 'antigravity' as const, adapterVersion: '0.2.0' };

      // 3a. Multi-turno onde Turno 1 delegou sub1 (ainda running) e Turno 2 ja terminou.
      const multiId = '11111111-1111-4111-8111-111111111111';
      const sub1Id = '22222222-2222-4222-8222-222222222222';
      const peerDoneId = '33333333-3333-4333-8333-333333333333';
      const grandParentId = '44444444-4444-4444-8444-444444444444';
      const midChildId = '55555555-5555-4555-8555-555555555555';
      const grandChildId = '66666666-6666-4666-8666-666666666666';
      const selfLoopId = '77777777-7777-4777-8777-777777777777';
      const cycleA = '88888888-8888-4888-8888-888888888888';
      const cycleB = '99999999-9999-4999-8999-999999999999';

      ingest.execute([
        // Multi-turno: Turno 1 delega sub1 (running), Turno 2 conclui.
        {
          nativeId: 'mt:p1',
          source: src,
          projectId: project.id,
          sessionId: multiId,
          occurredAt: '2026-12-19T05:00:00.000Z',
          receivedAt: '2026-12-19T05:00:00.000Z',
          sequence: 0,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: multiId,
            visibility: 'full',
            content: 'Turno 1 com subagente ativo',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'mt:del-sub1',
          source: src,
          projectId: project.id,
          sessionId: multiId,
          occurredAt: '2026-12-19T05:00:05.000Z',
          receivedAt: '2026-12-19T05:00:05.000Z',
          sequence: 1,
          actor: { id: multiId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: { fromAgentId: multiId, toAgentId: sub1Id, role: 'Sub 1' },
          fidelity: 'native',
        },
        {
          nativeId: 'mt:p2',
          source: src,
          projectId: project.id,
          sessionId: multiId,
          occurredAt: '2026-12-19T05:05:00.000Z',
          receivedAt: '2026-12-19T05:05:00.000Z',
          sequence: 2,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: multiId,
            visibility: 'full',
            content: 'Turno 2 ja concluido',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'mt:stop',
          source: src,
          projectId: project.id,
          sessionId: multiId,
          occurredAt: '2026-12-19T05:05:10.000Z',
          receivedAt: '2026-12-19T05:05:10.000Z',
          sequence: 3,
          actor: { id: multiId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: { terminationReason: 'NO_TOOL_CALL', fullyIdle: true },
          fidelity: 'native',
        },
        // sub1 continua running e tambem trocou mensagem com peerDoneId (ja concluido).
        {
          nativeId: 'sub1:start',
          source: src,
          projectId: project.id,
          sessionId: sub1Id,
          occurredAt: '2026-12-19T05:00:06.000Z',
          receivedAt: '2026-12-19T05:00:06.000Z',
          actor: { id: sub1Id, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        // peerDoneId recebeu mensagem de sub1 (running) e respondeu a sub1, mas peerDoneId JA CONCLUIU.
        {
          nativeId: 'peer:prompt',
          source: src,
          projectId: project.id,
          sessionId: peerDoneId,
          occurredAt: '2026-12-19T05:00:07.000Z',
          receivedAt: '2026-12-19T05:00:07.000Z',
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: peerDoneId,
            visibility: 'full',
            content: 'Sessao peer concluida',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'peer:msg-from-sub1',
          source: src,
          projectId: project.id,
          sessionId: peerDoneId,
          occurredAt: '2026-12-19T05:00:08.000Z',
          receivedAt: '2026-12-19T05:00:08.000Z',
          actor: { id: sub1Id, kind: 'subagent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: sub1Id,
            toAgentId: peerDoneId,
            visibility: 'summary',
            summary: 'Ping do peer ativo',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'peer:stop',
          source: src,
          projectId: project.id,
          sessionId: peerDoneId,
          occurredAt: '2026-12-19T05:00:10.000Z',
          receivedAt: '2026-12-19T05:00:10.000Z',
          actor: { id: peerDoneId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: { terminationReason: 'NO_TOOL_CALL', fullyIdle: true },
          fidelity: 'native',
        },
        // 3b. Cadeia multinivel: grandParent (running) -> midChild (completed legado) -> grandChild (running).
        {
          nativeId: 'gp:prompt',
          source: src,
          projectId: project.id,
          sessionId: grandParentId,
          occurredAt: '2026-12-19T05:00:00.000Z',
          receivedAt: '2026-12-19T05:00:00.000Z',
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: grandParentId,
            visibility: 'full',
            content: 'Orquestrador multinivel',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'gp:del-mid',
          source: src,
          projectId: project.id,
          sessionId: grandParentId,
          occurredAt: '2026-12-19T05:00:01.000Z',
          receivedAt: '2026-12-19T05:00:01.000Z',
          actor: { id: grandParentId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: grandParentId,
            toAgentId: midChildId,
            role: 'Mid Agent',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'mid:del-gc',
          source: src,
          projectId: project.id,
          sessionId: midChildId,
          occurredAt: '2026-12-19T05:00:02.000Z',
          receivedAt: '2026-12-19T05:00:02.000Z',
          actor: { id: midChildId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: midChildId,
            toAgentId: grandChildId,
            role: 'Leaf Worker',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'mid:legacy-stop',
          source: src,
          projectId: project.id,
          sessionId: midChildId,
          occurredAt: '2026-12-19T05:00:03.000Z',
          receivedAt: '2026-12-19T05:00:03.000Z',
          actor: { id: midChildId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: { terminationReason: 'NO_TOOL_CALL', fullyIdle: false },
          fidelity: 'native',
        },
        {
          nativeId: 'gc:start',
          source: src,
          projectId: project.id,
          sessionId: grandChildId,
          occurredAt: '2026-12-19T05:00:04.000Z',
          receivedAt: '2026-12-19T05:00:04.000Z',
          actor: { id: grandChildId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        // 3c. Self-loop (selfLoopId -> selfLoopId): NAO pode ocultar selfLoopId da listagem.
        {
          nativeId: 'sl:prompt',
          source: src,
          projectId: project.id,
          sessionId: selfLoopId,
          occurredAt: '2026-12-19T05:00:00.000Z',
          receivedAt: '2026-12-19T05:00:00.000Z',
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: selfLoopId,
            visibility: 'full',
            content: 'Sessao com self-loop',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'sl:self-del',
          source: src,
          projectId: project.id,
          sessionId: selfLoopId,
          occurredAt: '2026-12-19T05:00:01.000Z',
          receivedAt: '2026-12-19T05:00:01.000Z',
          actor: { id: selfLoopId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: selfLoopId,
            toAgentId: selfLoopId,
            role: 'Self',
          },
          fidelity: 'native',
        },
        // 3d. Ciclo puro ocioso A <-> B (ambos > 15 min ociosos: reconciliacao deve concluir ambos sem deadlock).
        {
          nativeId: 'cycA:del-B',
          source: src,
          projectId: project.id,
          sessionId: cycleA,
          occurredAt: '2026-12-19T04:00:00.000Z',
          receivedAt: '2026-12-19T04:00:00.000Z',
          actor: { id: cycleA, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: { fromAgentId: cycleA, toAgentId: cycleB, role: 'Cycle B' },
          fidelity: 'native',
        },
        {
          nativeId: 'cycB:del-A',
          source: src,
          projectId: project.id,
          sessionId: cycleB,
          occurredAt: '2026-12-19T04:00:01.000Z',
          receivedAt: '2026-12-19T04:00:01.000Z',
          actor: { id: cycleB, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: { fromAgentId: cycleB, toAgentId: cycleA, role: 'Cycle A' },
          fidelity: 'native',
        },
      ]);

      const listed = new ListSessionsUseCase(
        persistence.sessions,
        persistence.events,
      ).execute(project.id);
      const graphUseCase = new GetSessionGraphUseCase(persistence);

      // Multi-turno: Turno 1 (com sub1 rodando) = running; Turno 2 (ja concluido) = completed — 100% consistente!
      const multiTurns = listed.filter(
        (s) => parseTurnSessionId(s.id)?.baseSessionId === multiId,
      );
      expect(multiTurns).toHaveLength(2);
      const [turn2Listed, turn1Listed] = multiTurns;
      expect(turn2Listed?.title).toBe('Turno 2 ja concluido');
      expect(turn2Listed?.status).toBe('completed');
      expect(turn1Listed?.title).toBe('Turno 1 com subagente ativo');
      expect(turn1Listed?.status).toBe('running');

      const turn2Graph = graphUseCase.execute({
        projectId: project.id,
        sessionId: turn2Listed?.id ?? '',
      });
      const turn1Graph = graphUseCase.execute({
        projectId: project.id,
        sessionId: turn1Listed?.id ?? '',
      });
      expect(turn2Graph?.state).toBe('completed');
      expect(turn2Graph?.session?.status).toBe('completed');
      expect(turn1Graph?.state).toBe('active');
      expect(turn1Graph?.session?.status).toBe('running');

      // Peer concluido NAO sofre falso positivo de running apesar de mensagem com sub1 (running)!
      const peerGraph = graphUseCase.execute({
        projectId: project.id,
        sessionId: peerDoneId,
      });
      expect(peerGraph?.state).toBe('completed');
      expect(peerGraph?.session?.status).toBe('completed');

      // Cadeia 3 niveis (grandParent -> midChild[completed] -> grandChild[running]):
      // tanto ListSessionsUseCase quanto GetSessionGraphUseCase mostram grandParent e midChild como running!
      expect(listed.find((s) => s.id === grandParentId)?.status).toBe(
        'running',
      );
      const gpGraph = graphUseCase.execute({
        projectId: project.id,
        sessionId: grandParentId,
      });
      expect(gpGraph?.state).toBe('active');
      expect(gpGraph?.actors.find((a) => a.id === midChildId)?.status).toBe(
        'running',
      );
      expect(gpGraph?.actors.find((a) => a.id === midChildId)?.isActive).toBe(
        true,
      );

      // Self-loop NAO oculta selfLoopId.
      expect(listed.some((s) => s.id === selfLoopId)).toBe(true);

      // Reconciliacao:
      // - grandParent NAO pode ser reconciliado enquanto grandChild esta ativo (mesmo com midChild completed)!
      // - Ciclo ocioso A <-> B (> 15 min) e reconciliado sem deadlock!
      // - Sessao com Stop(fullyIdle: false) -> PHASE_CHANGED(waiting) apos transcript.mtimeMs reconcilia em 2 min!
      const waitingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const waitingLogs = join(
        geminiHome,
        'antigravity',
        'brain',
        waitingId,
        '.system_generated',
        'logs',
      );
      mkdirSync(waitingLogs, { recursive: true });
      const waitingTranscript = join(waitingLogs, 'transcript.jsonl');
      const tWaitBase = new Date('2026-12-19T05:00:00.000Z');
      writeFileSync(
        waitingTranscript,
        `${[
          JSON.stringify({
            step_index: 0,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: tWaitBase.toISOString(),
            content: `Finalizar tarefa em ${projPosix}`,
          }),
          JSON.stringify({
            step_index: 1,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: '2026-12-19T05:00:05.000Z',
            tool_calls: [],
          }),
        ].join('\n')}\n`,
        'utf8',
      );
      const tTranscriptMtime = new Date('2026-12-19T05:00:05.000Z');
      utimesSync(waitingTranscript, tTranscriptMtime, tTranscriptMtime);

      // Hook Stop(fullyIdle: false) gravou PHASE_CHANGED(waiting) 2s DEPOIS de transcript.mtimeMs.
      ingest.execute([
        {
          nativeId: 'wait:hook-waiting',
          source: { ...src, originalEventType: 'hook:Stop' },
          projectId: project.id,
          sessionId: waitingId,
          occurredAt: '2026-12-19T05:00:07.000Z',
          receivedAt: '2026-12-19T05:00:07.000Z',
          actor: { id: waitingId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
          data: { phase: 'waiting', fullyIdle: false },
          fidelity: 'native',
        },
      ]);

      // Avanca relogio apenas 3 minutos (> FINISHED_TURN_IDLE_MS=2min, < ABANDONED_SESSION_IDLE_MS=15min):
      // - waitingId reconcilia em 2 min apesar do waiting hook pos-mtime;
      // - grandChild continua recente (4s antes de tCheck? Aqui gc:start foi em 05:00:04 -> +3min < 15min, sem transcript -> ainda running!);
      // - grandParent NAO reconcilia porque grandChild (neto) ainda esta running!
      // - cycleA e cycleB (> 60 min ociosos) reconciliam sem deadlock!
      const tCheck = new Date(
        tWaitBase.getTime() + FINISHED_TURN_IDLE_MS + 60_000,
      );
      expect(
        tCheck.getTime() - Date.parse('2026-12-19T04:00:00.000Z'),
      ).toBeGreaterThan(ABANDONED_SESSION_IDLE_MS);
      const adapter = new AntigravityAdapter({
        persistence,
        ingestEvents: ingest,
        dataDir,
        geminiHomeDir: geminiHome,
        now: () => tCheck,
      });
      adapter.applyConfiguration({
        project,
        detailProfile: 'diagnostic',
        enableDiagnosticRule: false,
        authorized: true,
      });
      adapter.syncProject(project);

      expect(persistence.sessions.findById(waitingId)?.status).toBe(
        'completed',
      );
      expect(persistence.sessions.findById(grandChildId)?.status).toBe(
        'running',
      );
      expect(persistence.sessions.findById(grandParentId)?.status).toBe(
        'running',
      );
      expect(persistence.sessions.findById(cycleA)?.status).toBe('completed');
      expect(persistence.sessions.findById(cycleB)?.status).toBe('completed');

      // 4. Fallback de loadSessionDelegations sem listSessionDelegations pagina >500 delegacoes.
      const bulkDelegations = Array.from({ length: 520 }, (_, i) => ({
        nativeId: `bulk-del-${i}`,
        source: src,
        projectId: project.id,
        sessionId: 'bulk-parent',
        occurredAt: new Date(
          Date.parse('2026-12-19T07:00:00.000Z') + i * 1000,
        ).toISOString(),
        receivedAt: '2026-12-19T07:10:00.000Z',
        actor: { id: 'bulk-parent', kind: 'agent' as const },
        type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
        data: {
          fromAgentId: 'bulk-parent',
          toAgentId: `bulk-child-${i}`,
          role: 'Bulk Worker',
        },
        fidelity: 'native' as const,
      }));
      ingest.execute(bulkDelegations);

      const fallbackRepo = {
        insertIfAbsent: persistence.events.insertIfAbsent.bind(
          persistence.events,
        ),
        query: persistence.events.query.bind(persistence.events),
      };
      const loadedFallback = loadSessionDelegations(fallbackRepo, project.id);
      expect(
        loadedFallback.some((link) => link.childAgentId === 'bulk-child-519'),
      ).toBe(true);
    } finally {
      persistence.close();
    }
  });

  it('oculta subagente orfao mesmo quando hook SessionStart chega antes do SYSTEM_MESSAGE', () => {
    const root = makeTempDir('ac-orphan-hook-');
    const persistence = new SqlitePersistence(join(root, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'orphan-hook', rootPath: root });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const parentId = '11111111-1111-4111-8111-111111111111';
      const orphanId = '22222222-2222-4222-8222-222222222222';
      const src = { harness: 'antigravity' as const, adapterVersion: '0.2.0' };

      ingest.execute([
        {
          nativeId: 'p:start',
          source: src,
          projectId: project.id,
          sessionId: parentId,
          occurredAt: '2026-12-19T06:00:00.000Z',
          receivedAt: '2026-12-19T06:00:00.000Z',
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: 'user',
            toAgentId: parentId,
            visibility: 'summary',
            summary: '/swarm auditar',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'o:hook-start',
          source: { ...src, originalEventType: 'hook:SessionStart' },
          projectId: project.id,
          sessionId: orphanId,
          occurredAt: '2026-12-19T06:00:01.000Z',
          receivedAt: '2026-12-19T06:00:01.000Z',
          sequence: 1,
          actor: { id: orphanId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
        {
          nativeId: 'o:sys-msg',
          source: {
            ...src,
            originalEventType: 'transcript:SYSTEM:SYSTEM_MESSAGE',
          },
          projectId: project.id,
          sessionId: orphanId,
          occurredAt: '2026-12-19T06:00:02.000Z',
          receivedAt: '2026-12-19T06:00:02.000Z',
          sequence: 2,
          actor: { id: parentId, kind: 'subagent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            fromAgentId: parentId,
            toAgentId: orphanId,
            visibility: 'metadata-only',
          },
          fidelity: 'native',
        },
      ]);

      const listed = new ListSessionsUseCase(
        persistence.sessions,
        persistence.events,
      ).execute(project.id);
      expect(listed.some((s) => s.id === orphanId)).toBe(false);
    } finally {
      persistence.close();
    }
  });

  it('cobre A-04, A-05, M-03 e M-06: terminal fora de ordem, mesmo segundo, sequence em delegação, reuso via mensagem e ciclo de 3 nós', () => {
    const root = makeTempDir('ac-lote3-turns-');
    const persistence = new SqlitePersistence(join(root, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'repo', rootPath: root });
      const ingest = new IngestEventsUseCase(persistence, sha256Hex);
      const src = { harness: 'antigravity' as const, adapterVersion: '0.2.0' };

      // A-04: SESSION_COMPLETED atrasado nao sobrescreve atividade mais recente;
      // prompt de usuario (seq > 0) no mesmo segundo reabre sessao.
      ingest.execute([
        {
          nativeId: 'a04:p1',
          source: src,
          projectId: project.id,
          sessionId: 'sess-a04',
          occurredAt: '2026-12-19T10:00:00.000Z',
          receivedAt: '2026-12-19T10:00:00.000Z',
          sequence: 0,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: { direction: 'inbound', visibility: 'metadata-only' },
          fidelity: 'native',
        },
        {
          nativeId: 'a04:p2',
          source: src,
          projectId: project.id,
          sessionId: 'sess-a04',
          occurredAt: '2026-12-19T10:05:00.000Z',
          receivedAt: '2026-12-19T10:05:00.000Z',
          sequence: 2,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: { direction: 'inbound', visibility: 'metadata-only' },
          fidelity: 'native',
        },
        {
          nativeId: 'a04:late-stop',
          source: src,
          projectId: project.id,
          sessionId: 'sess-a04',
          occurredAt: '2026-12-19T10:01:00.000Z',
          receivedAt: '2026-12-19T10:05:01.000Z',
          sequence: 1,
          actor: { id: 'sess-a04', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: {},
          fidelity: 'native',
        },
      ]);
      expect(persistence.sessions.findById('sess-a04')?.status).toBe('running');
      expect(
        persistence.sessions.findById('sess-a04')?.endedAt,
      ).toBeUndefined();

      ingest.execute([
        {
          nativeId: 'a04:stop-now',
          source: src,
          projectId: project.id,
          sessionId: 'sess-a04',
          occurredAt: '2026-12-19T10:05:00.000Z',
          receivedAt: '2026-12-19T10:05:02.000Z',
          sequence: 3,
          actor: { id: 'sess-a04', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: {},
          fidelity: 'native',
        },
        {
          nativeId: 'a04:same-sec-resume',
          source: src,
          projectId: project.id,
          sessionId: 'sess-a04',
          occurredAt: '2026-12-19T10:05:00.000Z',
          receivedAt: '2026-12-19T10:05:03.000Z',
          sequence: 4,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: { direction: 'inbound', visibility: 'metadata-only' },
          fidelity: 'native',
        },
      ]);
      expect(persistence.sessions.findById('sess-a04')?.status).toBe('running');

      // A-05 + M-03: colisao de mesmo segundo entre delegation (seq 10) e prompt Turno 2 (seq 11)
      // atribui subagente running apenas ao Turno 1, mesmo se Turno 2 trocar mensagem com ele.
      ingest.execute([
        {
          nativeId: 'a05:t1',
          source: src,
          projectId: project.id,
          sessionId: 'sess-seq',
          occurredAt: '2026-12-19T11:00:00.000Z',
          receivedAt: '2026-12-19T11:00:00.000Z',
          sequence: 0,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: { direction: 'inbound', visibility: 'summary', summary: 'T1' },
          fidelity: 'native',
        },
        {
          nativeId: 'a05:del',
          source: src,
          projectId: project.id,
          sessionId: 'sess-seq',
          occurredAt: '2026-12-19T11:00:10.000Z',
          receivedAt: '2026-12-19T11:00:10.000Z',
          sequence: 10,
          actor: { id: 'sess-seq', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: { fromAgentId: 'sess-seq', toAgentId: 'sub-seq', role: 'w1' },
          fidelity: 'native',
        },
        {
          nativeId: 'a05:t2',
          source: src,
          projectId: project.id,
          sessionId: 'sess-seq',
          occurredAt: '2026-12-19T11:00:10.000Z',
          receivedAt: '2026-12-19T11:00:10.000Z',
          sequence: 11,
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: { direction: 'inbound', visibility: 'summary', summary: 'T2' },
          fidelity: 'native',
        },
        {
          nativeId: 'a05:t2-msg',
          source: src,
          projectId: project.id,
          sessionId: 'sess-seq',
          occurredAt: '2026-12-19T11:00:12.000Z',
          receivedAt: '2026-12-19T11:00:12.000Z',
          sequence: 12,
          actor: { id: 'sess-seq', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          data: {
            direction: 'outbound',
            fromAgentId: 'sess-seq',
            toAgentId: 'sub-seq',
            visibility: 'metadata-only',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'a05:stop',
          source: src,
          projectId: project.id,
          sessionId: 'sess-seq',
          occurredAt: '2026-12-19T11:00:13.000Z',
          receivedAt: '2026-12-19T11:00:13.000Z',
          sequence: 13,
          actor: { id: 'sess-seq', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: {},
          fidelity: 'native',
        },
        {
          nativeId: 'sub-seq:start',
          source: src,
          projectId: project.id,
          sessionId: 'sub-seq',
          occurredAt: '2026-12-19T11:00:11.000Z',
          receivedAt: '2026-12-19T11:00:11.000Z',
          actor: { id: 'sub-seq', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
      ]);

      const listedSeq = new ListSessionsUseCase(
        persistence.sessions,
        persistence.events,
      )
        .execute(project.id)
        .filter((s) => s.id.startsWith('sess-seq::turn::'));
      const turn1 = listedSeq.find((s) => s.title === 'T1');
      const turn2 = listedSeq.find((s) => s.title === 'T2');
      expect(turn1?.status).toBe('running');
      expect(turn2?.status).toBe('completed');
      const graphUc = new GetSessionGraphUseCase(persistence);
      expect(
        turn1
          ? graphUc.execute({ projectId: project.id, sessionId: turn1.id })
              ?.session?.status
          : undefined,
      ).toBe('running');
      expect(
        turn2
          ? graphUc.execute({ projectId: project.id, sessionId: turn2.id })
              ?.session?.status
          : undefined,
      ).toBe('completed');

      // M-06: ciclo de 3 nos (A -> B -> C -> A) com prompts reais nao oculta sessoes
      // e preserva descendentes em computeDescendantEffectiveStatuses.
      ingest.execute([
        {
          nativeId: 'm06:ap',
          source: src,
          projectId: project.id,
          sessionId: 'cyc-a',
          occurredAt: '2026-12-19T12:00:00.000Z',
          receivedAt: '2026-12-19T12:00:00.000Z',
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            visibility: 'summary',
            summary: 'Cyc A',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'm06:bp',
          source: src,
          projectId: project.id,
          sessionId: 'cyc-b',
          occurredAt: '2026-12-19T12:00:01.000Z',
          receivedAt: '2026-12-19T12:00:01.000Z',
          actor: { kind: 'user' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: {
            direction: 'inbound',
            visibility: 'summary',
            summary: 'Cyc B',
          },
          fidelity: 'native',
        },
        {
          nativeId: 'm06:ab',
          source: src,
          projectId: project.id,
          sessionId: 'cyc-a',
          occurredAt: '2026-12-19T12:00:02.000Z',
          receivedAt: '2026-12-19T12:00:02.000Z',
          actor: { id: 'cyc-a', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: { fromAgentId: 'cyc-a', toAgentId: 'cyc-b' },
          fidelity: 'native',
        },
        {
          nativeId: 'm06:bc',
          source: src,
          projectId: project.id,
          sessionId: 'cyc-b',
          occurredAt: '2026-12-19T12:00:03.000Z',
          receivedAt: '2026-12-19T12:00:03.000Z',
          actor: { id: 'cyc-b', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: { fromAgentId: 'cyc-b', toAgentId: 'cyc-c' },
          fidelity: 'native',
        },
        {
          nativeId: 'm06:ca',
          source: src,
          projectId: project.id,
          sessionId: 'cyc-c',
          occurredAt: '2026-12-19T12:00:04.000Z',
          receivedAt: '2026-12-19T12:00:04.000Z',
          actor: { id: 'cyc-c', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: { fromAgentId: 'cyc-c', toAgentId: 'cyc-a' },
          fidelity: 'native',
        },
        {
          nativeId: 'm06:cstart',
          source: src,
          projectId: project.id,
          sessionId: 'cyc-c',
          occurredAt: '2026-12-19T12:00:05.000Z',
          receivedAt: '2026-12-19T12:00:05.000Z',
          actor: { id: 'cyc-c', kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
      ]);

      const listedCyc = new ListSessionsUseCase(
        persistence.sessions,
        persistence.events,
      ).execute(project.id);
      expect(listedCyc.some((s) => s.title === 'Cyc A')).toBe(true);
      expect(listedCyc.some((s) => s.title === 'Cyc B')).toBe(true);
    } finally {
      persistence.close();
    }
  });
});

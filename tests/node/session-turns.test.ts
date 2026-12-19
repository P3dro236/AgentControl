import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AntigravityAdapter } from '../../src/adapters/harness/antigravity/antigravity-adapter';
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
});

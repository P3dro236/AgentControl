import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  applyPrivacyFilter,
  buildDeduplicationKey,
  CANONICAL_EVENT_TYPES,
  canonicalJsonStringify,
  deriveEventId,
  validateCanonicalEvent,
  validateIngestEventInput,
} from '../../src/core/events';

const sha256 = (input: string): string =>
  createHash('sha256').update(input, 'utf8').digest('hex');

const BASE_EVENT = {
  schemaVersion: 1 as const,
  source: { harness: 'antigravity' as const, adapterVersion: '0.1.0' },
  projectId: 'proj-1',
  sessionId: 'sess-1',
  occurredAt: '2026-12-18T02:00:00.000Z',
  receivedAt: '2026-12-18T02:00:00.100Z',
  type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
  data: { toolName: 'read_file', status: 'running', input: { path: 'a.ts' } },
  fidelity: 'native' as const,
};

describe('Contrato canonico e validacao runtime', () => {
  it('aceita evento valido e tipos desconhecidos futuros com data objeto plano', () => {
    const valid = validateIngestEventInput(BASE_EVENT);
    expect(valid.ok).toBe(true);

    const unknownFuture = validateIngestEventInput({
      ...BASE_EVENT,
      type: 'future.harness.custom_metric',
      data: { nested: { ok: true } },
    });
    expect(unknownFuture.ok).toBe(true);
  });

  it('rejeita schemaVersion invalida, timestamp invalido, data array e payloads malformados', () => {
    const badVersion = validateIngestEventInput({
      ...BASE_EVENT,
      schemaVersion: 2,
    });
    expect(badVersion.ok).toBe(false);
    if (!badVersion.ok) {
      expect(badVersion.issues[0]?.code).toBe('UNSUPPORTED_SCHEMA_VERSION');
    }

    expect(
      validateIngestEventInput({ ...BASE_EVENT, occurredAt: 'not-a-date' }).ok,
    ).toBe(false);
    expect(
      validateIngestEventInput({
        ...BASE_EVENT,
        occurredAt: '2026-02-31T00:00:00Z',
      }).ok,
    ).toBe(false);
    expect(validateIngestEventInput({ ...BASE_EVENT, data: [1, 2] }).ok).toBe(
      false,
    );
    expect(
      validateIngestEventInput({
        ...BASE_EVENT,
        type: CANONICAL_EVENT_TYPES.FILE_MODIFIED,
        data: { path: '', change: 'modified', source: 'filesystem' },
      }).ok,
    ).toBe(false);
    expect(
      validateIngestEventInput({
        ...BASE_EVENT,
        type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
        data: { direction: 'sideways', visibility: 'full' },
      }).ok,
    ).toBe(false);
    expect(validateCanonicalEvent(BASE_EVENT).ok).toBe(false);
  });

  it('serializa JSON de forma deterministica independente da ordem das chaves', () => {
    const a = canonicalJsonStringify({ b: 2, a: { y: 1, x: 2 }, u: undefined });
    const b = canonicalJsonStringify({ a: { x: 2, y: 1 }, b: 2 });
    expect(a).toBe(b);
  });

  it('gera chaves de deduplicacao deterministicas sem usar timestamp isolado', () => {
    const first = validateIngestEventInput({
      ...BASE_EVENT,
      nativeId: 'native-42',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }

    const nativeKey = buildDeduplicationKey(first.value, sha256);
    expect(nativeKey).toBe(
      'native:["antigravity","proj-1","sess-1","native-42"]',
    );
    expect(deriveEventId(nativeKey, undefined, sha256)).toMatch(
      /^evt_[a-f0-9]{24}$/,
    );

    const seqA = validateIngestEventInput({
      ...BASE_EVENT,
      sequence: 7,
      data: { toolName: 'read_file', status: 'running', input: { b: 2, a: 1 } },
    });
    const seqB = validateIngestEventInput({
      ...BASE_EVENT,
      sequence: 7,
      receivedAt: '2026-12-18T02:05:00.000Z',
      data: { status: 'running', input: { a: 1, b: 2 }, toolName: 'read_file' },
    });
    expect(seqA.ok && seqB.ok).toBe(true);
    if (seqA.ok && seqB.ok) {
      expect(buildDeduplicationKey(seqA.value, sha256)).toBe(
        buildDeduplicationKey(seqB.value, sha256),
      );
    }

    // Mesmo timestamp, payloads distintos => chaves distintas.
    const noSeqA = validateIngestEventInput({
      ...BASE_EVENT,
      data: { toolName: 'a', status: 'running' },
    });
    const noSeqB = validateIngestEventInput({
      ...BASE_EVENT,
      data: { toolName: 'b', status: 'running' },
    });
    expect(noSeqA.ok && noSeqB.ok).toBe(true);
    if (noSeqA.ok && noSeqB.ok) {
      expect(buildDeduplicationKey(noSeqA.value, sha256)).not.toBe(
        buildDeduplicationKey(noSeqB.value, sha256),
      );
    }
  });

  it('aplica filtro de privacidade antes da persistencia em mensagens e ferramentas', () => {
    const msg = validateIngestEventInput({
      ...BASE_EVENT,
      type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
      data: {
        direction: 'outbound',
        visibility: 'full',
        content: 'segredo do usuario',
        summary: 'resumo sensivel',
      },
    });
    expect(msg.ok).toBe(true);
    if (msg.ok) {
      const sanitized = applyPrivacyFilter(msg.value, {
        redactMessageContent: true,
      });
      expect(sanitized.data.content).toBeUndefined();
      expect(sanitized.data.summary).toBeUndefined();
      expect(sanitized.data.visibility).toBe('redacted');
    }

    const sessionEvt = validateIngestEventInput({
      ...BASE_EVENT,
      type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
      data: { title: 'Titulo sensivel' },
    });
    expect(sessionEvt.ok).toBe(true);
    if (sessionEvt.ok) {
      const sanitizedSession = applyPrivacyFilter(sessionEvt.value, {
        redactMessageContent: true,
      });
      expect(sanitizedSession.data.title).toBeUndefined();
    }

    const toolFailed = validateIngestEventInput({
      ...BASE_EVENT,
      type: CANONICAL_EVENT_TYPES.TOOL_FAILED,
      data: {
        toolName: 'run_command',
        status: 'failed',
        output: 'secret stdout',
        error: 'secret err',
        message: 'secret msg',
        summary: 'secret sum',
      },
    });
    expect(toolFailed.ok).toBe(true);
    if (toolFailed.ok) {
      const sanitizedFail = applyPrivacyFilter(toolFailed.value, {
        redactToolOutputs: true,
      });
      expect(sanitizedFail.data.output).toBeUndefined();
      expect(sanitizedFail.data.error).toBeUndefined();
      expect(sanitizedFail.data.message).toBeUndefined();
      expect(sanitizedFail.data.summary).toBeUndefined();
    }

    const tool = validateIngestEventInput({
      ...BASE_EVENT,
      data: {
        toolName: 'run_command',
        status: 'succeeded',
        input: { cmd: 'echo secret' },
        output: 'secret',
      },
    });
    expect(tool.ok).toBe(true);
    if (tool.ok) {
      const sanitized = applyPrivacyFilter(tool.value, {
        redactToolArguments: true,
        redactToolOutputs: true,
      });
      expect(sanitized.data.input).toBeUndefined();
      expect(sanitized.data.output).toBeUndefined();
      expect(sanitized.data.toolName).toBe('run_command');
    }
  });

  it('normaliza startedAt/completedAt UTC, faz trim de IDs, rejeita ::turn:: e valida agent.delegated/phase.changed', () => {
    const rawTool = {
      ...BASE_EVENT,
      projectId: '  proj-1  ',
      sessionId: '  sess-1  ',
      source: { harness: 'antigravity', adapterVersion: '  0.2.0  ' },
      data: {
        toolName: 'read_file',
        status: 'succeeded',
        startedAt: '2026-12-19T07:00:00-03:00',
        completedAt: '2026-12-19T07:00:02-03:00',
      },
    };
    const toolRes = validateIngestEventInput(rawTool);
    expect(toolRes.ok).toBe(true);
    if (toolRes.ok) {
      expect(toolRes.value.projectId).toBe('proj-1');
      expect(toolRes.value.sessionId).toBe('sess-1');
      expect(toolRes.value.source.adapterVersion).toBe('0.2.0');
      expect(toolRes.value.data.startedAt).toBe('2026-12-19T10:00:00.000Z');
      expect(toolRes.value.data.completedAt).toBe('2026-12-19T10:00:02.000Z');
      // Nao muta objeto de entrada.
      expect(rawTool.data.startedAt).toBe('2026-12-19T07:00:00-03:00');
    }

    const reservedSession = validateIngestEventInput({
      ...BASE_EVENT,
      sessionId: 'base::turn::evt-1',
    });
    expect(reservedSession.ok).toBe(false);
    if (!reservedSession.ok) {
      expect(
        reservedSession.issues.some((i) => i.code === 'RESERVED_SEPARATOR'),
      ).toBe(true);
    }

    const badDelegated = validateIngestEventInput({
      ...BASE_EVENT,
      type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
      data: { fromAgentId: 'parent' },
    });
    expect(badDelegated.ok).toBe(false);

    const badPhase = validateIngestEventInput({
      ...BASE_EVENT,
      type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
      data: { phase: '   ' },
    });
    expect(badPhase.ok).toBe(false);

    // Nao permite bypass da validacao de payload usando espacos ao redor de `type`.
    const spacedType = validateIngestEventInput({
      ...BASE_EVENT,
      type: `  ${CANONICAL_EVENT_TYPES.AGENT_DELEGATED}  `,
      data: {},
    });
    expect(spacedType.ok).toBe(false);

    // Normaliza campos string obrigatorios e opcionais dentro de `data`.
    const trimmedDelegated = validateIngestEventInput({
      ...BASE_EVENT,
      type: `  ${CANONICAL_EVENT_TYPES.AGENT_DELEGATED}  `,
      data: {
        fromAgentId: '  parent-1  ',
        toAgentId: '  child-1  ',
        role: '  reviewer  ',
        typeName: '  research  ',
      },
    });
    expect(trimmedDelegated.ok).toBe(true);
    if (trimmedDelegated.ok) {
      expect(trimmedDelegated.value.type).toBe(
        CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
      );
      expect(trimmedDelegated.value.data).toEqual({
        fromAgentId: 'parent-1',
        toAgentId: 'child-1',
        role: 'reviewer',
        typeName: 'research',
      });
    }
  });
});

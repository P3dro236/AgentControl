import type { DetailProfile } from '../../../core/domain/integration';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
} from '../../../core/events';
import {
  ADAPTER_VERSION,
  isPlainObject,
  shapeToolArgs,
  shapeToolOutput,
  trimNonEmpty,
} from './parser-utils';

export interface HookParseContext {
  readonly projectId: string;
  readonly sourcePath: string;
  readonly detailProfile: DetailProfile;
  readonly receivedAt: string;
  readonly lineNumber: number;
}

export interface HookParseOutput {
  readonly events: readonly IngestEventInput[];
  readonly discoveredTranscriptPath?: string;
  readonly conversationId?: string;
  readonly hasToolHook?: boolean;
}

export function parseAntigravityHookRecord(
  raw: unknown,
  ctx: HookParseContext,
): HookParseOutput {
  if (!isPlainObject(raw)) {
    return { events: [] };
  }

  const envelope = isPlainObject(raw.payload) ? raw.payload : raw;
  const hookEventName =
    typeof envelope.hookEventName === 'string'
      ? envelope.hookEventName
      : 'UNKNOWN';
  const conversationId = trimNonEmpty(envelope.conversationId);
  const occurredAt =
    typeof raw.capturedAt === 'string' &&
    !Number.isNaN(Date.parse(raw.capturedAt))
      ? new Date(Date.parse(raw.capturedAt)).toISOString()
      : ctx.receivedAt;
  const discoveredTranscriptPath = trimNonEmpty(envelope.transcriptPath);

  const baseSource = {
    harness: 'antigravity' as const,
    adapterVersion: ADAPTER_VERSION,
    originalEventType: `hook:${hookEventName}`,
    sourcePath: ctx.sourcePath,
  };

  if (hookEventName === 'SessionStart' && conversationId) {
    return {
      discoveredTranscriptPath,
      events: [
        {
          nativeId: `ag:${conversationId}:session.started`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: conversationId,
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: ctx.lineNumber,
          actor: { id: conversationId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
          data: {},
          fidelity: 'native',
        },
      ],
    };
  }

  if (hookEventName === 'PreToolUse' && isPlainObject(envelope.toolCall)) {
    const toolName =
      typeof envelope.toolCall.name === 'string'
        ? envelope.toolCall.name
        : 'unknown_tool';
    const callId =
      typeof envelope.toolCall.id === 'string'
        ? envelope.toolCall.id
        : `line-${ctx.lineNumber}`;
    const input = shapeToolArgs(envelope.toolCall.args, ctx.detailProfile);

    return {
      discoveredTranscriptPath,
      conversationId,
      hasToolHook: true,
      events: [
        {
          nativeId: `ag-hook:${conversationId ?? 'none'}:pre:${callId}`,
          source: baseSource,
          projectId: ctx.projectId,
          ...(conversationId ? { sessionId: conversationId } : {}),
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: ctx.lineNumber,
          correlationId: callId,
          ...(conversationId
            ? { actor: { id: conversationId, kind: 'agent' as const } }
            : {}),
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId: callId,
            toolName,
            status: 'running',
            startedAt: occurredAt,
            ...(input !== undefined ? { input } : {}),
          },
          fidelity: 'native',
        },
      ],
    };
  }

  if (hookEventName === 'PostToolUse' && isPlainObject(envelope.toolCall)) {
    const toolName =
      typeof envelope.toolCall.name === 'string'
        ? envelope.toolCall.name
        : 'unknown_tool';
    const callId =
      typeof envelope.toolCall.id === 'string'
        ? envelope.toolCall.id
        : `line-${ctx.lineNumber}`;
    const error = trimNonEmpty(envelope.error);
    const output = shapeToolOutput(error, ctx.detailProfile);

    return {
      discoveredTranscriptPath,
      conversationId,
      hasToolHook: true,
      events: [
        {
          nativeId: `ag-hook:${conversationId ?? 'none'}:post:${callId}`,
          source: baseSource,
          projectId: ctx.projectId,
          ...(conversationId ? { sessionId: conversationId } : {}),
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: ctx.lineNumber,
          correlationId: callId,
          ...(conversationId
            ? { actor: { id: conversationId, kind: 'agent' as const } }
            : {}),
          type: error
            ? CANONICAL_EVENT_TYPES.TOOL_FAILED
            : CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
          data: {
            invocationId: callId,
            toolName,
            status: error ? 'failed' : 'succeeded',
            completedAt: occurredAt,
            ...(output !== undefined ? { output } : {}),
          },
          fidelity: 'native',
        },
      ],
    };
  }

  if (hookEventName === 'Stop' && conversationId) {
    const reason =
      typeof envelope.terminationReason === 'string'
        ? envelope.terminationReason
        : 'UNKNOWN';
    const isError = reason === 'ERROR';
    const executionNum =
      typeof envelope.executionNum === 'number' ? envelope.executionNum : 0;
    const isWaitingForAsyncWork =
      !isError &&
      (envelope.fullyIdle === false || envelope.continuationActive === true);

    if (isWaitingForAsyncWork) {
      // Quando `fullyIdle: false` ou `continuationActive: true`, o agente pai apenas
      // cedeu o turno para aguardar um subagente ou tarefa em segundo plano.
      return {
        discoveredTranscriptPath,
        conversationId,
        events: [
          {
            nativeId: `ag-hook:${conversationId}:waiting:${executionNum}:${ctx.lineNumber}`,
            source: baseSource,
            projectId: ctx.projectId,
            sessionId: conversationId,
            occurredAt,
            receivedAt: ctx.receivedAt,
            sequence: ctx.lineNumber,
            actor: { id: conversationId, kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
            data: {
              phase: 'waiting',
              terminationReason: reason,
              fullyIdle: Boolean(envelope.fullyIdle),
              continuationActive: Boolean(envelope.continuationActive),
            },
            fidelity: 'native',
          },
        ],
      };
    }

    return {
      discoveredTranscriptPath,
      conversationId,
      events: [
        {
          nativeId: `ag-hook:${conversationId}:stop:${executionNum}:${ctx.lineNumber}`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: conversationId,
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: ctx.lineNumber,
          actor: { id: conversationId, kind: 'agent' },
          type: isError
            ? CANONICAL_EVENT_TYPES.SESSION_FAILED
            : CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
          data: {
            terminationReason: reason,
            fullyIdle: Boolean(envelope.fullyIdle),
          },
          fidelity: 'native',
        },
      ],
    };
  }

  if (
    ctx.detailProfile === 'diagnostic' &&
    (hookEventName === 'PreInvocation' || hookEventName === 'PostInvocation')
  ) {
    return {
      discoveredTranscriptPath,
      events: [
        {
          nativeId: `ag-hook:${conversationId ?? 'none'}:${hookEventName}:${ctx.lineNumber}`,
          source: baseSource,
          projectId: ctx.projectId,
          ...(conversationId ? { sessionId: conversationId } : {}),
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: ctx.lineNumber,
          type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
          data: {
            hookEventName,
            invocationNum:
              typeof envelope.invocationNum === 'number'
                ? envelope.invocationNum
                : undefined,
          },
          fidelity: 'native',
        },
      ],
    };
  }

  return { discoveredTranscriptPath, events: [] };
}

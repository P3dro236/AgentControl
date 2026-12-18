import type { DetailProfile } from '../../../core/domain/integration';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
} from '../../../core/events';

const ADAPTER_VERSION = '0.2.0';
const DETAILED_MAX_CHARS = 280;
const DIAGNOSTIC_MAX_CHARS = 16_384;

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
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncateText(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}…`;
}

function shapeArgs(args: unknown, profile: DetailProfile): unknown {
  if (profile === 'essential' || !isPlainObject(args)) {
    return undefined;
  }
  if (profile === 'detailed') {
    const summary: Record<string, unknown> = {};
    for (const key of ['CommandLine', 'Path', 'Role', 'TypeName']) {
      if (key in args) {
        const val = args[key];
        summary[key] =
          typeof val === 'string' ? truncateText(val, DETAILED_MAX_CHARS) : val;
      }
    }
    return Object.keys(summary).length > 0 ? summary : undefined;
  }
  const serialized = JSON.stringify(args);
  return serialized.length <= DIAGNOSTIC_MAX_CHARS
    ? args
    : { truncated: truncateText(serialized, DIAGNOSTIC_MAX_CHARS) };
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
  const conversationId =
    typeof envelope.conversationId === 'string' &&
    envelope.conversationId.trim().length > 0
      ? envelope.conversationId
      : undefined;
  const occurredAt =
    typeof raw.capturedAt === 'string' &&
    !Number.isNaN(Date.parse(raw.capturedAt))
      ? new Date(Date.parse(raw.capturedAt)).toISOString()
      : ctx.receivedAt;
  const discoveredTranscriptPath =
    typeof envelope.transcriptPath === 'string' &&
    envelope.transcriptPath.trim().length > 0
      ? envelope.transcriptPath
      : undefined;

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
    const input = shapeArgs(envelope.toolCall.args, ctx.detailProfile);

    return {
      discoveredTranscriptPath,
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
    const error =
      typeof envelope.error === 'string' && envelope.error.length > 0
        ? envelope.error
        : undefined;

    return {
      discoveredTranscriptPath,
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
            ...(error ? { output: error } : {}),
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

    return {
      discoveredTranscriptPath,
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

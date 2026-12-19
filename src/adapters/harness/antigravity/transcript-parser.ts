import type { DetailProfile } from '../../../core/domain/integration';
import { cleanAgentMessageText } from '../../../core/domain/message-text';
import { deriveSessionTitleFromPrompt } from '../../../core/domain/session-turns';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
} from '../../../core/events';
import {
  ADAPTER_VERSION,
  DETAILED_MAX_CHARS,
  DIAGNOSTIC_MAX_CHARS,
  isPlainObject,
  shapeToolArgs,
  trimNonEmpty,
  truncateText,
} from './parser-utils';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CREATED_AT_LINE_REGEX = /^Created At:\s*(.+)$/m;
const COMPLETED_AT_LINE_REGEX = /^Completed At:\s*(.+)$/m;
const SUBAGENT_ID_REGEX = /"conversationId"\s*:\s*"([^"]+)"/;
const SYSTEM_MSG_REGEX =
  /\[Message\]\s+timestamp=([^\s]+)\s+sender=([^\s]+)\s+priority=[^\s]+\s+content=([\s\S]*?)(?:\n<\/SYSTEM_MESSAGE>|$)/;

interface PendingToolCall {
  readonly invocationId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
}

export interface TranscriptCorrelationState {
  readonly pendingTools: PendingToolCall[];
}

export function createTranscriptCorrelationState(): TranscriptCorrelationState {
  return { pendingTools: [] };
}

export interface TranscriptParseContext {
  readonly projectId: string;
  readonly conversationId: string;
  readonly sourcePath: string;
  readonly detailProfile: DetailProfile;
  readonly receivedAt: string;
  readonly state: TranscriptCorrelationState;
  readonly skipToolLifecycleEvents?: boolean;
}

function unwrapArgValue(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    return raw;
  }
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    trimmed === 'null' ||
    /^-?\d+(?:\.\d+)?$/.test(trimmed)
  ) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return raw;
    }
  }
  return raw;
}

function unwrapToolArgs(rawArgs: unknown): Record<string, unknown> {
  if (!isPlainObject(rawArgs)) {
    return {};
  }
  const unwrapped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawArgs)) {
    unwrapped[key] = unwrapArgValue(value);
  }
  return unwrapped;
}

function shapeMessageData(
  base: Record<string, unknown>,
  rawText: string | undefined,
  profile: DetailProfile,
): Record<string, unknown> {
  if (profile === 'essential' || rawText === undefined) {
    return { ...base, visibility: 'metadata-only' };
  }
  const cleaned = cleanAgentMessageText(rawText);
  if (cleaned.length === 0) {
    return { ...base, visibility: 'metadata-only' };
  }
  if (profile === 'detailed') {
    return {
      ...base,
      visibility: 'summary',
      summary: truncateText(cleaned, DETAILED_MAX_CHARS),
    };
  }
  return {
    ...base,
    visibility: 'full',
    content: truncateText(cleaned, DIAGNOSTIC_MAX_CHARS),
  };
}

function shapeToolOutput(
  content: string | undefined,
  profile: DetailProfile,
): unknown {
  if (profile === 'essential' || !content) {
    return undefined;
  }
  if (profile === 'detailed') {
    return truncateText(content, DETAILED_MAX_CHARS);
  }
  return truncateText(content, DIAGNOSTIC_MAX_CHARS);
}

function parseOptionalIso(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

export interface TranscriptTailRecordSummary {
  readonly isFinishedTurn: boolean;
  readonly createdAt?: string;
}

export function summarizeTranscriptTailRecord(
  raw: unknown,
): TranscriptTailRecordSummary | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const toolCalls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
  const isFinishedTurn =
    raw.source === 'MODEL' &&
    raw.type === 'PLANNER_RESPONSE' &&
    raw.status === 'DONE' &&
    toolCalls.length === 0;
  const createdAt = parseOptionalIso(
    typeof raw.created_at === 'string' ? raw.created_at : undefined,
  );
  return {
    isFinishedTurn,
    ...(createdAt ? { createdAt } : {}),
  };
}

export function parseAntigravityTranscriptRecord(
  raw: unknown,
  ctx: TranscriptParseContext,
): IngestEventInput[] {
  if (!isPlainObject(raw)) {
    return [];
  }

  // Nota: input_tokens, cache_read_tokens e output_tokens são intencionalmente ignorados.
  const stepIndex = typeof raw.step_index === 'number' ? raw.step_index : 0;
  const source = typeof raw.source === 'string' ? raw.source : 'UNKNOWN';
  const type = typeof raw.type === 'string' ? raw.type : 'UNKNOWN';
  const occurredAt =
    parseOptionalIso(
      typeof raw.created_at === 'string' ? raw.created_at : undefined,
    ) ?? ctx.receivedAt;
  const content = typeof raw.content === 'string' ? raw.content : undefined;
  const model = trimNonEmpty(raw.model);
  const events: IngestEventInput[] = [];

  const baseSource = {
    harness: 'antigravity' as const,
    adapterVersion: ADAPTER_VERSION,
    originalEventType: `transcript:${source}:${type}`,
    sourcePath: ctx.sourcePath,
  };

  if (source === 'USER_EXPLICIT' && type === 'USER_INPUT') {
    if (stepIndex === 0) {
      const derivedTitle =
        ctx.detailProfile === 'essential'
          ? undefined
          : deriveSessionTitleFromPrompt(content);
      events.push({
        nativeId: `ag:${ctx.conversationId}:session.started`,
        source: baseSource,
        projectId: ctx.projectId,
        sessionId: ctx.conversationId,
        occurredAt,
        receivedAt: ctx.receivedAt,
        sequence: stepIndex,
        actor: { kind: 'user' },
        type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
        data: derivedTitle ? { title: derivedTitle } : {},
        fidelity: 'native',
      });
    }
    events.push({
      nativeId: `ag:${ctx.conversationId}:step:${stepIndex}:user-msg`,
      source: baseSource,
      projectId: ctx.projectId,
      sessionId: ctx.conversationId,
      occurredAt,
      receivedAt: ctx.receivedAt,
      sequence: stepIndex,
      actor: { kind: 'user' },
      type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
      data: shapeMessageData(
        {
          direction: 'inbound',
          fromAgentId: 'user',
          toAgentId: ctx.conversationId,
          contentFormat: 'text',
        },
        content,
        ctx.detailProfile,
      ),
      fidelity: 'native',
    });
    return events;
  }

  if (source === 'SYSTEM' && type === 'SYSTEM_MESSAGE' && content) {
    const match = SYSTEM_MSG_REGEX.exec(content);
    if (match) {
      const msgTimestamp = parseOptionalIso(match[1]) ?? occurredAt;
      const sender = match[2] ?? '';
      const body = match[3] ?? '';
      if (UUID_REGEX.test(sender)) {
        events.push({
          nativeId: `ag:${ctx.conversationId}:step:${stepIndex}:sys-msg`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: ctx.conversationId,
          occurredAt: msgTimestamp,
          receivedAt: ctx.receivedAt,
          sequence: stepIndex,
          actor: { id: sender, kind: 'subagent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          data: shapeMessageData(
            {
              direction: 'inbound',
              fromAgentId: sender,
              toAgentId: ctx.conversationId,
              contentFormat: 'markdown',
            },
            body,
            ctx.detailProfile,
          ),
          fidelity: 'native',
        });
      }
    }
    return events;
  }

  if (source === 'MODEL' && type === 'PLANNER_RESPONSE') {
    const toolCalls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
    for (let callIdx = 0; callIdx < toolCalls.length; callIdx += 1) {
      const call = toolCalls[callIdx];
      if (!isPlainObject(call) || typeof call.name !== 'string') {
        continue;
      }
      const toolName = call.name;
      const args = unwrapToolArgs(call.args);
      const invocationId = `ag:${ctx.conversationId}:step:${stepIndex}:call:${callIdx}`;
      ctx.state.pendingTools.push({ invocationId, toolName, args });

      if (toolName === 'exit_plan_mode' || toolName === 'enter_plan_mode') {
        events.push({
          nativeId: `${invocationId}:phase`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: ctx.conversationId,
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: stepIndex,
          actor: {
            id: ctx.conversationId,
            ...(model ? { label: model } : {}),
            kind: 'agent',
          },
          type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
          data: {
            phase: toolName === 'exit_plan_mode' ? 'execution' : 'planning',
          },
          fidelity: 'derived',
        });
      }

      if (toolName === 'send_message') {
        const recipient =
          typeof args.Recipient === 'string' ? args.Recipient : undefined;
        const messageText =
          typeof args.Message === 'string' ? args.Message : undefined;
        events.push({
          nativeId: `${invocationId}:msg-out`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: ctx.conversationId,
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: stepIndex,
          actor: { id: ctx.conversationId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          data: shapeMessageData(
            {
              direction: 'outbound',
              fromAgentId: ctx.conversationId,
              ...(recipient ? { toAgentId: recipient } : {}),
              contentFormat: 'markdown',
            },
            messageText,
            ctx.detailProfile,
          ),
          fidelity: 'native',
        });
      }

      if (!ctx.skipToolLifecycleEvents) {
        const input = shapeToolArgs(args, ctx.detailProfile);
        events.push({
          nativeId: `${invocationId}:started`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: ctx.conversationId,
          occurredAt,
          receivedAt: ctx.receivedAt,
          sequence: stepIndex,
          correlationId: invocationId,
          actor: {
            id: ctx.conversationId,
            ...(model ? { label: model } : {}),
            kind: 'agent',
          },
          type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
          data: {
            invocationId,
            toolName,
            status: 'running',
            startedAt: occurredAt,
            ...(input !== undefined ? { input } : {}),
          },
          fidelity: 'native',
        });
      }
    }
    return events;
  }

  if (source === 'MODEL' && type === 'GENERIC') {
    const pending = ctx.state.pendingTools.shift();
    const exitCode =
      typeof raw.exit_code === 'number' ? raw.exit_code : undefined;
    const hasErrorText =
      content?.includes('Encountered error in tool execution:') ?? false;
    const failed = (exitCode !== undefined && exitCode !== 0) || hasErrorText;
    const startedAt = parseOptionalIso(
      content ? CREATED_AT_LINE_REGEX.exec(content)?.[1] : undefined,
    );
    const completedAt =
      parseOptionalIso(
        content ? COMPLETED_AT_LINE_REGEX.exec(content)?.[1] : undefined,
      ) ?? occurredAt;
    const toolName = pending?.toolName ?? 'unknown_tool';
    const invocationId =
      pending?.invocationId ?? `ag:${ctx.conversationId}:step:${stepIndex}:res`;
    if (!ctx.skipToolLifecycleEvents) {
      const output = shapeToolOutput(content, ctx.detailProfile);
      events.push({
        nativeId: `${invocationId}:done`,
        source: baseSource,
        projectId: ctx.projectId,
        sessionId: ctx.conversationId,
        occurredAt: completedAt,
        receivedAt: ctx.receivedAt,
        sequence: stepIndex,
        correlationId: invocationId,
        actor: { id: ctx.conversationId, kind: 'agent' },
        type: failed
          ? CANONICAL_EVENT_TYPES.TOOL_FAILED
          : CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
        data: {
          invocationId,
          toolName,
          status: failed ? 'failed' : 'succeeded',
          ...(startedAt ? { startedAt } : {}),
          completedAt,
          ...(exitCode !== undefined ? { exitCode } : {}),
          ...(output !== undefined ? { output } : {}),
        },
        fidelity: pending ? 'native' : 'inferred',
      });
    }

    if (pending && !failed) {
      if (pending.toolName === 'invoke_subagent' && content) {
        const childId = SUBAGENT_ID_REGEX.exec(content)?.[1];
        if (childId) {
          const role = trimNonEmpty(pending.args.Role) ?? 'subagent';
          const promptText =
            typeof pending.args.Prompt === 'string'
              ? pending.args.Prompt
              : undefined;

          events.push({
            nativeId: `${invocationId}:delegated:${childId}`,
            source: baseSource,
            projectId: ctx.projectId,
            sessionId: ctx.conversationId,
            occurredAt: completedAt,
            receivedAt: ctx.receivedAt,
            sequence: stepIndex,
            correlationId: invocationId,
            actor: { id: ctx.conversationId, kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
            data: {
              fromAgentId: ctx.conversationId,
              toAgentId: childId,
              role,
              ...(typeof pending.args.TypeName === 'string'
                ? { typeName: pending.args.TypeName }
                : {}),
            },
            fidelity: 'native',
          });

          events.push({
            nativeId: `${invocationId}:subagent-started:${childId}`,
            source: baseSource,
            projectId: ctx.projectId,
            sessionId: ctx.conversationId,
            occurredAt: completedAt,
            receivedAt: ctx.receivedAt,
            sequence: stepIndex,
            correlationId: invocationId,
            actor: { id: childId, label: role, kind: 'subagent' },
            type: CANONICAL_EVENT_TYPES.AGENT_STARTED,
            data: { parentAgentId: ctx.conversationId, role },
            fidelity: 'native',
          });

          events.push({
            nativeId: `${invocationId}:delegation-prompt:${childId}`,
            source: baseSource,
            projectId: ctx.projectId,
            sessionId: ctx.conversationId,
            occurredAt: completedAt,
            receivedAt: ctx.receivedAt,
            sequence: stepIndex,
            correlationId: invocationId,
            actor: { id: ctx.conversationId, kind: 'agent' },
            type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
            data: shapeMessageData(
              {
                direction: 'outbound',
                fromAgentId: ctx.conversationId,
                toAgentId: childId,
                contentFormat: 'markdown',
              },
              promptText,
              ctx.detailProfile,
            ),
            fidelity: 'native',
          });
        }
      }

      if (
        (pending.toolName === 'write_file' ||
          pending.toolName === 'edit_file') &&
        typeof pending.args.Path === 'string' &&
        pending.args.Path.trim().length > 0
      ) {
        const isCreate =
          pending.toolName === 'write_file' &&
          (content?.includes('Created file.') ?? false);
        events.push({
          nativeId: `${invocationId}:file`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: ctx.conversationId,
          occurredAt: completedAt,
          receivedAt: ctx.receivedAt,
          sequence: stepIndex,
          correlationId: invocationId,
          actor: { id: ctx.conversationId, kind: 'agent' },
          type: isCreate
            ? CANONICAL_EVENT_TYPES.FILE_CREATED
            : CANONICAL_EVENT_TYPES.FILE_MODIFIED,
          data: {
            path: pending.args.Path,
            change: isCreate ? 'created' : 'modified',
            source: 'harness',
          },
          fidelity: 'derived',
        });
      }
    }
  }

  return events;
}

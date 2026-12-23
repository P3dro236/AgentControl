import type { DetailProfile } from '../../../core/domain/integration';
import { deriveSessionTitleFromPrompt } from '../../../core/domain/session-turns';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
} from '../../../core/events';
import { readTokenUsage } from '../transcript/usage';
import {
  ADAPTER_VERSION,
  isPlainObject,
  parseOptionalIso,
  shapeMessageData,
  shapeToolArgs,
  shapeToolOutput,
  trimNonEmpty,
} from './parser-utils';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CREATED_AT_LINE_REGEX = /^Created At:\s*(.+)$/m;
const COMPLETED_AT_LINE_REGEX = /^Completed At:\s*(.+)$/m;
const SUBAGENT_ID_REGEX = /"conversation(?:Id|_id)"\s*:\s*"([^"]+)"/;
const SWARM_ROLE_ASSIGNMENT_REGEX = /\bfor\s+@([a-z0-9][a-z0-9_-]{0,23})\b/i;
const SWARM_WAIT_MARKER = 'Waiting for a message';
const FAILED_RESULT_STATUSES = new Set(['ERROR', 'INVALID', 'CANCELED']);
const BACKGROUND_TASK_REGEX =
  /running as a background task with task id:\s*(\S+)/i;
const BACKGROUND_TASK_SENDER_REGEX = /\/task-\d+$/;
const BACKGROUND_TASK_END_REGEX =
  /^Task id "[^"]+" (finished|was canceled|failed)\b/;
const COMMAND_EXIT_CODE_REGEX = /^Command exited with code (-?\d+)/m;
const SYSTEM_MSG_REGEX =
  /\[Message\]\s+timestamp=([^\s]+)\s+sender=([^\s]+)\s+priority=[^\s]+\s+content=([\s\S]*?)(?:\n<\/SYSTEM_MESSAGE>|$)/;

interface PendingToolCall {
  readonly invocationId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  /** Os resultados de um passo vêm nos passos seguintes, na ordem das chamadas. */
  readonly resultStepIndex?: number;
}

export interface TranscriptCorrelationState {
  readonly pendingTools: PendingToolCall[];
  readonly swarmWorkersByName: Map<string, string>;
  /** Comandos que seguem rodando em segundo plano, por id da tarefa. */
  readonly backgroundTools: Map<string, PendingToolCall>;
  lastStepIndex?: number;
  /**
   * O arquivo foi reescrito e reutiliza números de passo: registros posteriores a este
   * instante recebem identificadores próprios. Vale sempre a primeira reescrita, para que
   * os identificadores não mudem depois.
   */
  rewrittenAfter?: string;
}

export function createTranscriptCorrelationState(): TranscriptCorrelationState {
  return {
    pendingTools: [],
    swarmWorkersByName: new Map<string, string>(),
    backgroundTools: new Map<string, PendingToolCall>(),
  };
}

export function extractSwarmRoleFromAssignment(
  text: string | undefined,
): string | undefined {
  if (!text) {
    return undefined;
  }
  return trimNonEmpty(SWARM_ROLE_ASSIGNMENT_REGEX.exec(text)?.[1]);
}

interface SwarmAddedWorker {
  readonly name: string;
  readonly conversationId: string;
}

function extractTrailingJsonObject(
  content: string,
): Record<string, unknown> | null {
  const lines = content.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i]?.trim() ?? '';
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isPlainObject(parsed)) {
        return parsed;
      }
    } catch {
      // Tenta linhas/candidatos anteriores.
    }
  }
  const end = content.lastIndexOf('}');
  if (end < 0) {
    return null;
  }
  let searchFrom = end;
  while (searchFrom >= 0) {
    const start = content.lastIndexOf('{', searchFrom);
    if (start < 0) {
      break;
    }
    try {
      const parsed: unknown = JSON.parse(content.slice(start, end + 1));
      if (isPlainObject(parsed)) {
        return parsed;
      }
    } catch {
      // Continua buscando abertura anterior.
    }
    searchFrom = start - 1;
  }
  return null;
}

function extractSwarmAddedWorkers(
  content: string,
  args: Record<string, unknown>,
  parentConversationId: string,
): SwarmAddedWorker[] {
  const workers: SwarmAddedWorker[] = [];
  const seen = new Set<string>();
  const pushWorker = (nameRaw: unknown, idRaw: unknown) => {
    const id = trimNonEmpty(idRaw);
    if (!id || id === parentConversationId || seen.has(id)) {
      return;
    }
    const name =
      trimNonEmpty(nameRaw) ?? trimNonEmpty(args.name) ?? 'swarm-worker';
    seen.add(id);
    workers.push({ name, conversationId: id });
  };

  const parsed = extractTrailingJsonObject(content);
  if (parsed) {
    pushWorker(parsed.name, parsed.conversation_id ?? parsed.conversationId);
    for (const key of ['workers', 'added', 'members'] as const) {
      const list = parsed[key];
      if (!Array.isArray(list)) {
        continue;
      }
      for (const entry of list) {
        if (isPlainObject(entry)) {
          pushWorker(entry.name, entry.conversation_id ?? entry.conversationId);
        }
      }
    }
  }

  if (workers.length === 0) {
    const match = SUBAGENT_ID_REGEX.exec(content);
    if (match?.[1]) {
      pushWorker(args.name, match[1]);
    }
  }

  return workers;
}

function extractSwarmKilledNames(
  content: string,
  args: Record<string, unknown>,
): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const pushName = (raw: unknown) => {
    const name = trimNonEmpty(raw);
    if (!name || seen.has(name)) {
      return;
    }
    seen.add(name);
    names.push(name);
  };

  const parsed = extractTrailingJsonObject(content);
  if (parsed) {
    if (parsed.status === 'killed') {
      pushName(parsed.name);
    }
    if (Array.isArray(parsed.killed)) {
      for (const entry of parsed.killed) {
        pushName(isPlainObject(entry) ? entry.name : entry);
      }
    }
    if (
      names.length === 0 &&
      typeof parsed.status === 'string' &&
      parsed.status !== 'killed'
    ) {
      return [];
    }
  }
  if (names.length === 0 && args.action === 'kill') {
    pushName(args.name);
  }
  return names;
}

function dequeueMatchingPendingTool(
  pendingTools: PendingToolCall[],
  content: string | undefined,
  exitCode: number | undefined,
  stepIndex: number | undefined,
): PendingToolCall | undefined {
  if (pendingTools.length <= 1) {
    return pendingTools.shift();
  }

  const parsed = content ? extractTrailingJsonObject(content) : null;
  if (parsed && typeof parsed.status === 'string') {
    const status = parsed.status;
    const targetName = trimNonEmpty(parsed.name);
    if (
      status === 'added' ||
      status === 'killed' ||
      status === 'titled' ||
      status === 'members'
    ) {
      const expectedAction =
        status === 'added'
          ? 'add'
          : status === 'killed'
            ? 'kill'
            : status === 'titled'
              ? 'title'
              : 'status';
      const idxByName = targetName
        ? pendingTools.findIndex(
            (item) =>
              item.toolName === 'swarm' &&
              item.args.action === expectedAction &&
              trimNonEmpty(item.args.name) === targetName,
          )
        : -1;
      if (idxByName >= 0) {
        return pendingTools.splice(idxByName, 1)[0];
      }
      const idxByAction = pendingTools.findIndex(
        (item) =>
          item.toolName === 'swarm' && item.args.action === expectedAction,
      );
      if (idxByAction >= 0) {
        return pendingTools.splice(idxByAction, 1)[0];
      }
    } else if (targetName) {
      const idxByName = pendingTools.findIndex(
        (item) =>
          item.toolName === 'swarm' &&
          trimNonEmpty(item.args.name) === targetName,
      );
      if (idxByName >= 0) {
        return pendingTools.splice(idxByName, 1)[0];
      }
    }
  }

  const idxByStep =
    stepIndex === undefined
      ? -1
      : pendingTools.findIndex((item) => item.resultStepIndex === stepIndex);
  if (idxByStep >= 0) {
    return pendingTools.splice(idxByStep, 1)[0];
  }

  if (content) {
    if (content.trimStart().startsWith(SWARM_WAIT_MARKER)) {
      const idx = pendingTools.findIndex(
        (item) => item.toolName === 'swarm_wait',
      );
      if (idx >= 0) {
        return pendingTools.splice(idx, 1)[0];
      }
    }
    if (/"conversationId"\s*:/.test(content)) {
      const idx = pendingTools.findIndex(
        (item) => item.toolName === 'invoke_subagent',
      );
      if (idx >= 0) {
        return pendingTools.splice(idx, 1)[0];
      }
    }
    if (/"conversation_id"\s*:/.test(content)) {
      const idx = pendingTools.findIndex((item) => item.toolName === 'swarm');
      if (idx >= 0) {
        return pendingTools.splice(idx, 1)[0];
      }
    }
    if (content.includes('Created file.')) {
      const idx = pendingTools.findIndex(
        (item) => item.toolName === 'write_file',
      );
      if (idx >= 0) {
        return pendingTools.splice(idx, 1)[0];
      }
    }
    if (content.includes('Message sent')) {
      const idx = pendingTools.findIndex(
        (item) => item.toolName === 'send_message',
      );
      if (idx >= 0) {
        return pendingTools.splice(idx, 1)[0];
      }
    }
  }

  if (exitCode !== undefined) {
    const idx = pendingTools.findIndex(
      (item) =>
        item.toolName === 'run_command' || item.toolName === 'command_status',
    );
    if (idx >= 0) {
      return pendingTools.splice(idx, 1)[0];
    }
  }

  return pendingTools.shift();
}

export interface TranscriptParseContext {
  readonly projectId: string;
  readonly conversationId: string;
  readonly sourcePath: string;
  readonly detailProfile: DetailProfile;
  readonly receivedAt: string;
  readonly state: TranscriptCorrelationState;
  readonly skipToolLifecycleEvents?: boolean;
  readonly lineNumber?: number;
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

export interface TranscriptTailRecordSummary {
  readonly isFinishedTurn: boolean;
  readonly hasFailed?: boolean;
  readonly isWaitingOnBoard?: boolean;
  readonly createdAt?: string;
}

export function summarizeTranscriptTailRecord(
  raw: unknown,
): TranscriptTailRecordSummary | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const toolCalls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
  const isPlannerResponse =
    raw.source === 'MODEL' && raw.type === 'PLANNER_RESPONSE';
  const hasFailed =
    raw.type === 'ERROR_MESSAGE' ||
    (isPlannerResponse && raw.status === 'ERROR');
  const isFinishedTurn =
    hasFailed ||
    (isPlannerResponse &&
      (raw.status === 'CANCELED' ||
        (raw.status === 'DONE' && toolCalls.length === 0)));
  const isWaitingOnBoard =
    raw.source === 'MODEL' &&
    raw.type === 'GENERIC' &&
    raw.status === 'DONE' &&
    raw.exit_code === undefined &&
    typeof raw.content === 'string' &&
    raw.content.trimStart().startsWith(SWARM_WAIT_MARKER);
  const createdAt = parseOptionalIso(
    typeof raw.created_at === 'string' ? raw.created_at : undefined,
  );
  return {
    isFinishedTurn,
    ...(hasFailed ? { hasFailed: true } : {}),
    ...(isWaitingOnBoard ? { isWaitingOnBoard: true } : {}),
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

  const hasValidStepIndex =
    typeof raw.step_index === 'number' &&
    Number.isInteger(raw.step_index) &&
    raw.step_index >= 0;
  const stepIndex = hasValidStepIndex
    ? (raw.step_index as number)
    : (ctx.lineNumber ?? 0);
  if (
    hasValidStepIndex &&
    ctx.state.lastStepIndex !== undefined &&
    stepIndex < ctx.state.lastStepIndex
  ) {
    ctx.state.pendingTools.length = 0;
  }
  if (hasValidStepIndex) {
    ctx.state.lastStepIndex = stepIndex;
  }
  const source = typeof raw.source === 'string' ? raw.source : 'UNKNOWN';
  const type = typeof raw.type === 'string' ? raw.type : 'UNKNOWN';
  const occurredAt =
    parseOptionalIso(
      typeof raw.created_at === 'string' ? raw.created_at : undefined,
    ) ?? ctx.receivedAt;
  const content = typeof raw.content === 'string' ? raw.content : undefined;
  const model = trimNonEmpty(raw.model);
  const events: IngestEventInput[] = [];
  const isRewrittenStep =
    ctx.state.rewrittenAfter !== undefined &&
    occurredAt > ctx.state.rewrittenAfter;
  const stepId = `ag:${ctx.conversationId}:step:${stepIndex}${isRewrittenStep ? `@${occurredAt}` : ''}`;

  const baseSource = {
    harness: 'antigravity' as const,
    adapterVersion: ADAPTER_VERSION,
    originalEventType: `transcript:${source}:${type}`,
    sourcePath: ctx.sourcePath,
  };

  const isUserInput = source === 'USER_EXPLICIT' && type === 'USER_INPUT';
  if (hasValidStepIndex && stepIndex === 0) {
    const derivedTitle =
      isUserInput && ctx.detailProfile !== 'essential'
        ? deriveSessionTitleFromPrompt(content)
        : undefined;
    events.push({
      nativeId: `ag:${ctx.conversationId}:session.started`,
      source: baseSource,
      projectId: ctx.projectId,
      sessionId: ctx.conversationId,
      occurredAt,
      receivedAt: ctx.receivedAt,
      sequence: stepIndex,
      actor: isUserInput
        ? { kind: 'user' }
        : { id: ctx.conversationId, kind: 'agent' },
      type: CANONICAL_EVENT_TYPES.SESSION_STARTED,
      data: derivedTitle ? { title: derivedTitle } : {},
      fidelity: 'native',
    });
  }

  if (isUserInput) {
    // Novo turno do usuário invalida chamadas de ferramenta pendentes de um turno interrompido.
    ctx.state.pendingTools.length = 0;
    events.push({
      nativeId: `${stepId}:user-msg`,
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
          nativeId: `${stepId}:sys-msg`,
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
      const backgroundTool = ctx.state.backgroundTools.get(sender);
      const ending = BACKGROUND_TASK_SENDER_REGEX.test(sender)
        ? BACKGROUND_TASK_END_REGEX.exec(body.trimStart())?.[1]
        : undefined;
      if (backgroundTool && ending) {
        ctx.state.backgroundTools.delete(sender);
        const exitCodeText = COMMAND_EXIT_CODE_REGEX.exec(body)?.[1];
        const exitCode =
          exitCodeText === undefined ? undefined : Number(exitCodeText);
        const failed =
          ending !== 'finished' || (exitCode !== undefined && exitCode !== 0);
        const output = shapeToolOutput(body, ctx.detailProfile);
        if (!ctx.skipToolLifecycleEvents) {
          events.push({
            nativeId: `${backgroundTool.invocationId}:done`,
            source: baseSource,
            projectId: ctx.projectId,
            sessionId: ctx.conversationId,
            occurredAt: msgTimestamp,
            receivedAt: ctx.receivedAt,
            sequence: stepIndex,
            correlationId: backgroundTool.invocationId,
            actor: { id: ctx.conversationId, kind: 'agent' },
            type: failed
              ? CANONICAL_EVENT_TYPES.TOOL_FAILED
              : CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
            data: {
              invocationId: backgroundTool.invocationId,
              toolName: backgroundTool.toolName,
              status: failed ? 'failed' : 'succeeded',
              completedAt: msgTimestamp,
              ...(exitCode !== undefined ? { exitCode } : {}),
              ...(output !== undefined ? { output } : {}),
            },
            fidelity: 'native',
          });
        }
      }
    }
    return events;
  }

  if (source === 'MODEL' && type === 'PLANNER_RESPONSE') {
    const answer = trimNonEmpty(content);
    if (answer) {
      events.push({
        nativeId: `${stepId}:text`,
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
        type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
        data: shapeMessageData(
          {
            direction: 'outbound',
            fromAgentId: ctx.conversationId,
            toAgentId: 'user',
            contentFormat: 'markdown',
          },
          answer,
          ctx.detailProfile,
        ),
        fidelity: 'native',
      });
    }
    // Uma resposta cancelada ou com erro não chega a executar as ferramentas que pediu.
    const wasAborted = raw.status === 'CANCELED' || raw.status === 'ERROR';
    const toolCalls =
      Array.isArray(raw.tool_calls) && !wasAborted ? raw.tool_calls : [];
    for (let callIdx = 0; callIdx < toolCalls.length; callIdx += 1) {
      const call = toolCalls[callIdx];
      if (!isPlainObject(call)) {
        continue;
      }
      const toolName = trimNonEmpty(call.name);
      if (!toolName) {
        continue;
      }
      const args = unwrapToolArgs(call.args);
      const invocationId = `${stepId}:call:${callIdx}`;
      ctx.state.pendingTools.push({
        invocationId,
        toolName,
        args,
        ...(hasValidStepIndex
          ? { resultStepIndex: stepIndex + 1 + callIdx }
          : {}),
      });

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
        const recipient = trimNonEmpty(args.Recipient);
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
    const usage = readTokenUsage({
      input: raw.input_tokens,
      output: raw.output_tokens,
      cacheRead: raw.cache_read_tokens,
    });
    if (usage) {
      events.push({
        nativeId: `${stepId}:usage`,
        source: baseSource,
        projectId: ctx.projectId,
        sessionId: ctx.conversationId,
        occurredAt,
        receivedAt: ctx.receivedAt,
        sequence: stepIndex,
        actor: { id: ctx.conversationId, kind: 'agent' },
        type: CANONICAL_EVENT_TYPES.USAGE_REPORTED,
        data: { ...usage, ...(model ? { model } : {}) },
        fidelity: 'native',
      });
    }
    return events;
  }

  if (source === 'MODEL' && type === 'GENERIC') {
    const exitCode =
      typeof raw.exit_code === 'number' ? raw.exit_code : undefined;
    const pending = dequeueMatchingPendingTool(
      ctx.state.pendingTools,
      content,
      exitCode,
      hasValidStepIndex ? stepIndex : undefined,
    );
    const backgroundTaskId =
      raw.status === 'RUNNING' && pending?.toolName === 'run_command'
        ? BACKGROUND_TASK_REGEX.exec(content ?? '')?.[1]
        : undefined;
    if (pending && backgroundTaskId) {
      ctx.state.backgroundTools.set(backgroundTaskId, pending);
      return events;
    }
    const errorText = trimNonEmpty(raw.error);
    const hasErrorText =
      content?.includes('Encountered error in tool execution:') ?? false;
    const failed =
      (exitCode !== undefined && exitCode !== 0) ||
      hasErrorText ||
      errorText !== undefined ||
      FAILED_RESULT_STATUSES.has(String(raw.status));
    const startedAt = parseOptionalIso(
      content ? CREATED_AT_LINE_REGEX.exec(content)?.[1] : undefined,
    );
    const completedAt =
      parseOptionalIso(
        content ? COMPLETED_AT_LINE_REGEX.exec(content)?.[1] : undefined,
      ) ?? occurredAt;
    const toolName = pending?.toolName ?? 'unknown_tool';
    const invocationId = pending?.invocationId ?? `${stepId}:res`;
    if (!ctx.skipToolLifecycleEvents) {
      const output = shapeToolOutput(
        trimNonEmpty(content) ? content : errorText,
        ctx.detailProfile,
      );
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
          const typeName = trimNonEmpty(pending.args.TypeName);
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
              ...(typeName ? { typeName } : {}),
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

      if (pending.toolName === 'swarm' && content) {
        const parsedSwarm = extractTrailingJsonObject(content);
        const isAddAction =
          pending.args.action === 'add' || parsedSwarm?.status === 'added';
        const isKillAction =
          pending.args.action === 'kill' || parsedSwarm?.status === 'killed';

        if (isAddAction) {
          const addedWorkers = extractSwarmAddedWorkers(
            content,
            pending.args,
            ctx.conversationId,
          );
          const briefText =
            typeof pending.args.brief === 'string'
              ? pending.args.brief
              : undefined;
          for (const worker of addedWorkers) {
            ctx.state.swarmWorkersByName.set(
              worker.name,
              worker.conversationId,
            );
            events.push({
              nativeId: `${invocationId}:delegated:${worker.conversationId}`,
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
                toAgentId: worker.conversationId,
                role: worker.name,
                typeName: 'swarm-worker',
              },
              fidelity: 'native',
            });
            events.push({
              nativeId: `${invocationId}:subagent-started:${worker.conversationId}`,
              source: baseSource,
              projectId: ctx.projectId,
              sessionId: ctx.conversationId,
              occurredAt: completedAt,
              receivedAt: ctx.receivedAt,
              sequence: stepIndex,
              correlationId: invocationId,
              actor: {
                id: worker.conversationId,
                label: worker.name,
                kind: 'subagent',
              },
              type: CANONICAL_EVENT_TYPES.AGENT_STARTED,
              data: {
                parentAgentId: ctx.conversationId,
                role: worker.name,
              },
              fidelity: 'native',
            });
            events.push({
              nativeId: `${invocationId}:delegation-prompt:${worker.conversationId}`,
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
                  toAgentId: worker.conversationId,
                  contentFormat: 'markdown',
                },
                briefText,
                ctx.detailProfile,
              ),
              fidelity: 'native',
            });
          }
        } else if (isKillAction) {
          const killedNames = extractSwarmKilledNames(content, pending.args);
          for (const workerName of killedNames) {
            const childId = ctx.state.swarmWorkersByName.get(workerName);
            if (!childId) {
              continue;
            }
            events.push({
              nativeId: `${invocationId}:subagent-completed:${childId}`,
              source: baseSource,
              projectId: ctx.projectId,
              sessionId: ctx.conversationId,
              occurredAt: completedAt,
              receivedAt: ctx.receivedAt,
              sequence: stepIndex,
              correlationId: invocationId,
              actor: {
                id: childId,
                label: workerName,
                kind: 'subagent',
              },
              type: CANONICAL_EVENT_TYPES.AGENT_COMPLETED,
              data: {
                terminationReason: 'swarm-killed',
              },
              fidelity: 'native',
            });
            ctx.state.swarmWorkersByName.delete(workerName);
            events.push({
              nativeId: `${invocationId}:worker-session-completed:${childId}`,
              source: baseSource,
              projectId: ctx.projectId,
              sessionId: childId,
              occurredAt: completedAt,
              receivedAt: ctx.receivedAt,
              correlationId: invocationId,
              actor: { id: childId, kind: 'agent' },
              type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
              data: {
                terminationReason: 'swarm-killed',
              },
              fidelity: 'native',
            });
          }
        }
      }

      if (pending.toolName === 'swarm_wait') {
        events.push({
          nativeId: `${invocationId}:phase-waiting`,
          source: baseSource,
          projectId: ctx.projectId,
          sessionId: ctx.conversationId,
          occurredAt: completedAt,
          receivedAt: ctx.receivedAt,
          sequence: stepIndex,
          correlationId: invocationId,
          actor: { id: ctx.conversationId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.PHASE_CHANGED,
          data: { phase: 'waiting' },
          fidelity: 'derived',
        });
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

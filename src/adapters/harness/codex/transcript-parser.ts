import { deriveSessionTitleFromPrompt } from '../../../core/domain/session-turns';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
  type TokenUsage,
  type ToolStatus,
} from '../../../core/events';
import type { TranscriptRecordContext } from '../transcript/passive-transcript-adapter';
import {
  isPlainObject,
  parseOptionalIso,
  shapeMessageData,
  shapeToolArgs,
  shapeToolOutput,
  trimNonEmpty,
} from '../transcript/shaping';
import type { TranscriptSource } from '../transcript/source-files';
import { readTokenUsage } from '../transcript/usage';
import { readSubagentOrigin } from './session-discovery';

export const CODEX_ADAPTER_VERSION = '0.2.0';

const USER_ID = 'user';
const ROOT_AGENT_PATH = '/root';
const UUID_V7_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXIT_CODE_REGEX =
  /^(?:Exit code:|(?:Process|Command) exited with code)\s*(-?\d+)/m;
const RUNNING_CELL_REGEX = /^Script running with cell ID (\S+)/;
const EXIT_CODE_SEARCH_CHARS = 400;
const SUBAGENT_NOTIFICATION_REGEX =
  /^<subagent_notification>\s*([\s\S]*?)\s*<\/subagent_notification>/;
const AGENT_MESSAGE_PAYLOAD_REGEX = /(?:^|\n)Payload:\n([\s\S]*)$/;
const DETAILED_ARG_KEYS = [
  'cmd',
  'command',
  'input',
  'workdir',
  'path',
  'query',
  'target',
  'task_name',
] as const;

interface OpenToolCall {
  readonly toolName: string;
  readonly startedAt: string;
  /** Script em segundo plano cujo resultado esta chamada (`wait`) aguarda. */
  readonly awaitedCellId?: string;
}

interface ToolOutcome {
  readonly failed: boolean;
  readonly exitCode?: number;
}

export interface CodexState {
  readonly openTools: Map<string, OpenToolCall>;
  /** IDs já abertos pelo modelo; separa ferramentas aninhadas (`exec`) das chamadas diretas. */
  readonly knownCallIds: Set<string>;
  readonly outcomes: Map<string, ToolOutcome>;
  /** ID do script em segundo plano → chamada que o iniciou. */
  readonly runningCells: Map<string, string>;
  /** `agent_path` → ID da thread. */
  readonly agentPaths: Map<string, string>;
  /** Dentro do histórico copiado do pai no início de um fork. */
  replayingFork: boolean;
  forkedAt?: string;
  model?: string;
  phase: 'planning' | 'execution';
  titled: boolean;
  turnOpen: boolean;
  turnFailed: boolean;
  lastPrompt?: { readonly recordKind: string; readonly text: string };
  /** Último total acumulado da thread; o próximo `token_count` só conta o que passar dele. */
  tokenTotals?: TokenUsage;
}

export function createCodexState(source: TranscriptSource): CodexState {
  const agentPaths = new Map<string, string>();
  if (!source.parent) {
    agentPaths.set(ROOT_AGENT_PATH, source.sessionId);
  }
  return {
    openTools: new Map(),
    knownCallIds: new Set(),
    outcomes: new Map(),
    runningCells: new Map(),
    agentPaths,
    replayingFork: false,
    phase: 'execution',
    titled: false,
    turnOpen: false,
    turnFailed: false,
  };
}

export function isCodexTurnFinished(state: CodexState): boolean {
  return !state.turnOpen && state.openTools.size === 0;
}

function textFromContent(content: unknown): string | undefined {
  if (typeof content === 'string') {
    return trimNonEmpty(content);
  }
  if (!Array.isArray(content)) {
    // Formato antigo: `{ content, success }`.
    return isPlainObject(content)
      ? textFromContent(content.content)
      : undefined;
  }
  // `encrypted_content` não é texto legível e nunca é repassado.
  return trimNonEmpty(
    content
      .filter(isPlainObject)
      .map((part) => part.text)
      .filter((text): text is string => typeof text === 'string')
      .join('\n'),
  );
}

function parseArguments(raw: unknown): Record<string, unknown> {
  if (isPlainObject(raw)) {
    return raw;
  }
  if (typeof raw !== 'string') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : { input: raw };
  } catch {
    return { input: raw };
  }
}

/** Extrai o resultado só de marcadores explícitos; sem eles o status fica `unknown`. */
function outcomeFromOutput(
  output: unknown,
  text: string | undefined,
): ToolOutcome | undefined {
  if (isPlainObject(output) && typeof output.success === 'boolean') {
    return { failed: !output.success };
  }
  if (!text) {
    return undefined;
  }
  if (text.startsWith('unsupported custom tool call:')) {
    return { failed: true };
  }
  if (text.startsWith('Script completed')) {
    return { failed: false };
  }
  if (
    text.startsWith('Script failed') ||
    text.startsWith('Script terminated')
  ) {
    return { failed: true };
  }
  let exitCode: number | undefined;
  if (text.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(text);
      const metadata = isPlainObject(parsed) ? parsed.metadata : undefined;
      if (isPlainObject(metadata) && typeof metadata.exit_code === 'number') {
        exitCode = metadata.exit_code;
      }
    } catch {
      // Saída que apenas começa com `{`.
    }
  } else {
    const match = EXIT_CODE_REGEX.exec(text.slice(0, EXIT_CODE_SEARCH_CHARS));
    exitCode = match?.[1] !== undefined ? Number(match[1]) : undefined;
  }
  return exitCode === undefined
    ? undefined
    : { failed: exitCode !== 0, exitCode };
}

function isoFromMillis(value: unknown): string | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? new Date(value).toISOString()
    : undefined;
}

/**
 * Um fork copia o histórico do pai com novos horários. O primeiro turno próprio é o que tem
 * ID (UUIDv7, ordenado no tempo) posterior ao da thread.
 */
function isOwnTurn(
  turnId: string | undefined,
  threadId: string,
  occurredAt: string,
  forkedAt: string | undefined,
): boolean {
  if (turnId && UUID_V7_REGEX.test(turnId) && UUID_V7_REGEX.test(threadId)) {
    return turnId.toLowerCase() > threadId.toLowerCase();
  }
  return (
    forkedAt !== undefined &&
    Date.parse(occurredAt) - Date.parse(forkedAt) >= 1000
  );
}

const NO_TOKENS: TokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
};

/** No Codex a entrada inclui o que veio do cache ou foi gravado nele; aqui ela fica à parte. */
function readCodexUsage(raw: unknown): TokenUsage | undefined {
  if (!isPlainObject(raw)) {
    return undefined;
  }
  const usage = readTokenUsage({
    input: raw.input_tokens,
    output: raw.output_tokens,
    cacheRead: raw.cached_input_tokens,
    cacheCreation: raw.cache_write_input_tokens,
  });
  return (
    usage && {
      ...usage,
      inputTokens: Math.max(
        0,
        usage.inputTokens - usage.cacheReadTokens - usage.cacheCreationTokens,
      ),
    }
  );
}

function subtractUsage(total: TokenUsage, previous: TokenUsage): TokenUsage {
  const since = (field: keyof TokenUsage) =>
    Math.max(0, total[field] - previous[field]);
  return {
    inputTokens: since('inputTokens'),
    outputTokens: since('outputTokens'),
    cacheReadTokens: since('cacheReadTokens'),
    cacheCreationTokens: since('cacheCreationTokens'),
  };
}

function sumTokens(usage: TokenUsage): number {
  return (
    usage.inputTokens +
    usage.outputTokens +
    usage.cacheReadTokens +
    usage.cacheCreationTokens
  );
}

export function parseCodexRecord(
  raw: unknown,
  state: CodexState,
  context: TranscriptRecordContext,
): IngestEventInput[] {
  if (!isPlainObject(raw) || !isPlainObject(raw.payload)) {
    return [];
  }
  const { source, projectId, detailProfile, receivedAt, lineNumber } = context;
  const payload = raw.payload;
  const recordType = trimNonEmpty(raw.type) ?? 'unknown';
  const payloadType = trimNonEmpty(payload.type);
  const sessionId = source.sessionId;
  const parentId = source.parent?.parentSessionId;
  const occurredAt =
    parseOptionalIso(trimNonEmpty(raw.timestamp)) ?? receivedAt;
  // Linhas mudam de número quando o Codex regrava o arquivo em outro formato; o horário não.
  const timestamp = trimNonEmpty(raw.timestamp);
  const fallbackId = timestamp
    ? `at:${timestamp}:${JSON.stringify(payload).length}`
    : `line:${lineNumber}`;
  const events: IngestEventInput[] = [];

  const emit = (
    nativeSuffix: string,
    type: string,
    data: Record<string, unknown>,
    options: {
      readonly actor?: IngestEventInput['actor'];
      readonly fidelity?: IngestEventInput['fidelity'];
      readonly correlationId?: string;
      readonly occurredAt?: string;
    } = {},
  ): void => {
    const alreadyCaptured =
      nativeSuffix.includes(fallbackId) &&
      context.capturedByPreviousVersionUntil !== undefined &&
      occurredAt <= context.capturedByPreviousVersionUntil;
    if (alreadyCaptured) {
      // A versão anterior identificava este registro pelo número da linha.
      return;
    }
    events.push({
      nativeId: `cx:${sessionId}:${nativeSuffix}`,
      source: {
        harness: 'codex',
        adapterVersion: CODEX_ADAPTER_VERSION,
        originalEventType: `rollout:${recordType}${payloadType ? `:${payloadType}` : ''}`,
        sourcePath: source.transcriptPath,
      },
      projectId,
      sessionId,
      occurredAt: options.occurredAt ?? occurredAt,
      receivedAt,
      sequence: lineNumber,
      ...(options.correlationId
        ? { correlationId: options.correlationId }
        : {}),
      actor: options.actor ?? {
        id: sessionId,
        ...(state.model ? { label: state.model } : {}),
        kind: 'agent',
      },
      type,
      data,
      fidelity: options.fidelity ?? 'native',
    });
  };

  const emitMessage = (
    nativeSuffix: string,
    fromAgentId: string,
    toAgentId: string,
    text: string | undefined,
    actor?: IngestEventInput['actor'],
    contentFormat: 'text' | 'markdown' = 'markdown',
  ): void => {
    const outbound = fromAgentId === sessionId;
    emit(
      nativeSuffix,
      outbound
        ? CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT
        : CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
      shapeMessageData(
        {
          direction: outbound ? 'outbound' : 'inbound',
          fromAgentId,
          toAgentId,
          contentFormat,
        },
        text,
        detailProfile,
      ),
      actor ? { actor } : {},
    );
  };

  const startTool = (
    callId: string,
    toolName: string,
    input: Record<string, unknown>,
    startedAt: string,
  ): void => {
    const shapedInput = shapeToolArgs(input, detailProfile, DETAILED_ARG_KEYS);
    emit(
      `tool:${callId}:started`,
      CANONICAL_EVENT_TYPES.TOOL_STARTED,
      {
        invocationId: callId,
        toolName,
        status: 'running',
        startedAt,
        ...(shapedInput !== undefined ? { input: shapedInput } : {}),
      },
      { correlationId: callId, occurredAt: startedAt },
    );
  };

  const finishTool = (
    callId: string,
    toolName: string,
    outcome: ToolOutcome | undefined,
    outputText: string | undefined,
    startedAt: string | undefined,
    completedAt: string,
  ): void => {
    const status: ToolStatus = !outcome
      ? 'unknown'
      : outcome.failed
        ? 'failed'
        : 'succeeded';
    const output = shapeToolOutput(outputText, detailProfile);
    emit(
      `tool:${callId}:done`,
      outcome?.failed
        ? CANONICAL_EVENT_TYPES.TOOL_FAILED
        : CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
      {
        invocationId: callId,
        toolName,
        status,
        ...(startedAt ? { startedAt } : {}),
        completedAt,
        ...(outcome?.exitCode !== undefined
          ? { exitCode: outcome.exitCode }
          : {}),
        ...(output !== undefined ? { output } : {}),
      },
      { correlationId: callId, occurredAt: completedAt },
    );
  };

  /**
   * Resultado nativo de comando ou patch. Para chamadas diretas só guarda o desfecho, usado
   * quando a saída chegar; para chamadas feitas dentro de `exec`, é o único registro.
   */
  const recordExecution = (
    callId: string,
    toolName: string,
    input: Record<string, unknown>,
    outcome: ToolOutcome,
    outputText: string | undefined,
    startedAt: string,
    completedAt: string,
  ): void => {
    if (state.knownCallIds.has(callId)) {
      if (state.openTools.has(callId)) {
        state.outcomes.set(callId, outcome);
      }
      return;
    }
    state.knownCallIds.add(callId);
    startTool(callId, toolName, input, startedAt);
    finishTool(callId, toolName, outcome, outputText, startedAt, completedAt);
  };

  const recordFileChanges = (callId: string, changes: unknown): void => {
    if (!isPlainObject(changes)) {
      return;
    }
    for (const [path, change] of Object.entries(changes)) {
      if (!isPlainObject(change)) {
        continue;
      }
      const movedTo = trimNonEmpty(change.move_path);
      const kind =
        change.type === 'add'
          ? 'created'
          : change.type === 'delete'
            ? 'deleted'
            : change.type !== 'update'
              ? undefined
              : movedTo
                ? 'renamed'
                : 'modified';
      if (!kind) {
        continue;
      }
      emit(
        `tool:${callId}:file:${path}`,
        {
          created: CANONICAL_EVENT_TYPES.FILE_CREATED,
          deleted: CANONICAL_EVENT_TYPES.FILE_DELETED,
          renamed: CANONICAL_EVENT_TYPES.FILE_RENAMED,
          modified: CANONICAL_EVENT_TYPES.FILE_MODIFIED,
        }[kind],
        {
          path: movedTo ?? path,
          change: kind,
          ...(movedTo ? { previousPath: path } : {}),
          source: 'harness',
        },
        { correlationId: callId },
      );
    }
  };

  const recordPrompt = (
    recordKind: string,
    recordId: string,
    text: string | undefined,
  ): void => {
    // Algumas versões gravam o mesmo prompt em dois formatos no mesmo turno.
    if (
      text &&
      state.lastPrompt?.text === text &&
      state.lastPrompt.recordKind !== recordKind
    ) {
      return;
    }
    state.lastPrompt = text ? { recordKind, text } : undefined;
    if (!state.titled && !parentId) {
      const title =
        detailProfile === 'essential'
          ? undefined
          : deriveSessionTitleFromPrompt(text);
      if (title) {
        emit(
          'session.titled',
          CANONICAL_EVENT_TYPES.SESSION_UPDATED,
          { title },
          { fidelity: 'derived' },
        );
      }
    }
    state.titled = true;
    state.turnOpen = true;
    emitMessage(
      `${recordId}:prompt`,
      parentId ?? USER_ID,
      sessionId,
      text,
      parentId ? { id: parentId, kind: 'agent' } : { kind: 'user' },
      'text',
    );
  };

  const closeTurn = (
    terminationReason: string,
    turnId: string | undefined,
  ): void => {
    const failed = state.turnFailed;
    state.turnOpen = false;
    state.turnFailed = false;
    // Um script em segundo plano continua depois do turno e termina em outro `wait`.
    const backgroundCalls = new Set(state.runningCells.values());
    for (const callId of state.openTools.keys()) {
      if (!backgroundCalls.has(callId)) {
        state.openTools.delete(callId);
      }
    }
    state.outcomes.clear();
    emit(
      `turn:${turnId ?? fallbackId}:closed`,
      failed
        ? CANONICAL_EVENT_TYPES.SESSION_FAILED
        : CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
      { terminationReason: failed ? 'error' : terminationReason },
      { fidelity: 'derived' },
    );
  };

  if (recordType === 'session_meta') {
    if (trimNonEmpty(payload.id) !== sessionId) {
      state.replayingFork = true;
      return events;
    }
    state.forkedAt = occurredAt;
    const origin = readSubagentOrigin(payload);
    if (origin) {
      const rootId = trimNonEmpty(payload.session_id);
      if (origin.path) {
        const parentPath = origin.path.slice(0, origin.path.lastIndexOf('/'));
        state.agentPaths.set(origin.path, sessionId);
        state.agentPaths.set(parentPath, origin.parentThreadId);
      }
      if (rootId) {
        state.agentPaths.set(ROOT_AGENT_PATH, rootId);
      }
    }
    emit('session.started', CANONICAL_EVENT_TYPES.SESSION_STARTED, {});
    return events;
  }

  const turnId = trimNonEmpty(payload.turn_id);
  if (recordType === 'event_msg' && payloadType === 'token_count') {
    const info = isPlainObject(payload.info) ? payload.info : {};
    const total = readCodexUsage(info.total_token_usage);
    if (!total) {
      return events;
    }
    const delta = subtractUsage(total, state.tokenTotals ?? NO_TOKENS);
    state.tokenTotals = total;
    // O Codex repete o registro quando só os limites de uso mudam. No histórico copiado do pai,
    // o total serve de ponto de partida, mas o consumo já pertence a ele.
    if (state.replayingFork || sumTokens(delta) === 0) {
      return events;
    }
    const last = readCodexUsage(info.last_token_usage);
    emit(
      `usage:${timestamp ?? `line:${lineNumber}`}:${sumTokens(total)}`,
      CANONICAL_EVENT_TYPES.USAGE_REPORTED,
      { ...(last ?? delta), ...(state.model ? { model: state.model } : {}) },
      { fidelity: last ? 'native' : 'derived' },
    );
    return events;
  }

  if (state.replayingFork) {
    if (
      payloadType !== 'task_started' ||
      !isOwnTurn(turnId, sessionId, occurredAt, state.forkedAt)
    ) {
      return events;
    }
    state.replayingFork = false;
  }

  if (recordType === 'turn_context') {
    state.model = trimNonEmpty(payload.model) ?? state.model;
    return events;
  }

  if (recordType === 'response_item') {
    const callId = trimNonEmpty(payload.call_id);
    if (
      callId &&
      (payloadType === 'function_call' ||
        payloadType === 'custom_tool_call' ||
        payloadType === 'local_shell_call')
    ) {
      const toolName =
        trimNonEmpty(payload.name) ??
        (payloadType === 'local_shell_call' ? 'local_shell' : 'unknown_tool');
      state.turnOpen = true;
      state.knownCallIds.add(callId);
      const input = parseArguments(
        payload.arguments ?? payload.input ?? payload.action,
      );
      const awaitedCellId = trimNonEmpty(input.cell_id);
      state.openTools.set(callId, {
        toolName,
        startedAt: occurredAt,
        ...(awaitedCellId ? { awaitedCellId } : {}),
      });
      startTool(callId, toolName, input, occurredAt);
      return events;
    }

    if (
      callId &&
      (payloadType === 'function_call_output' ||
        payloadType === 'custom_tool_call_output')
    ) {
      const open = state.openTools.get(callId);
      const text = textFromContent(payload.output);
      const runningCellId = RUNNING_CELL_REGEX.exec(text ?? '')?.[1];
      if (runningCellId && open && !open.awaitedCellId) {
        // O script segue em segundo plano; quem traz o resultado é um `wait` posterior.
        state.runningCells.set(runningCellId, callId);
        return events;
      }
      const outcome =
        state.outcomes.get(callId) ??
        (runningCellId
          ? { failed: false }
          : outcomeFromOutput(payload.output, text));
      const scriptCallId = open?.awaitedCellId
        ? state.runningCells.get(open.awaitedCellId)
        : undefined;
      const script = scriptCallId
        ? state.openTools.get(scriptCallId)
        : undefined;
      if (open?.awaitedCellId && scriptCallId && script && !runningCellId) {
        finishTool(
          scriptCallId,
          script.toolName,
          outcome,
          text,
          script.startedAt,
          occurredAt,
        );
        state.openTools.delete(scriptCallId);
        state.runningCells.delete(open.awaitedCellId);
      }
      finishTool(
        callId,
        open?.toolName ?? 'unknown_tool',
        outcome,
        text,
        open?.startedAt,
        occurredAt,
      );
      state.openTools.delete(callId);
      state.outcomes.delete(callId);
      return events;
    }

    const recordId = trimNonEmpty(payload.id) ?? fallbackId;
    const text = textFromContent(payload.content);
    if (payloadType === 'message' && payload.role === 'assistant' && text) {
      emitMessage(`${recordId}:text`, sessionId, parentId ?? USER_ID, text);
      return events;
    }

    if (payloadType === 'message' && payload.role === 'user' && text) {
      const json = SUBAGENT_NOTIFICATION_REGEX.exec(text)?.[1];
      const notice = json ? parseArguments(json) : {};
      const childId = trimNonEmpty(notice.agent_path);
      const status = isPlainObject(notice.status) ? notice.status : {};
      if (childId && childId !== sessionId) {
        const actor = { id: childId, kind: 'subagent' as const };
        if ('completed' in status) {
          emitMessage(
            `${recordId}:report`,
            childId,
            sessionId,
            trimNonEmpty(status.completed),
            actor,
          );
          emit(
            `${recordId}:subagent-completed`,
            CANONICAL_EVENT_TYPES.AGENT_COMPLETED,
            {},
            { actor },
          );
        } else if ('errored' in status) {
          emit(
            `${recordId}:subagent-failed`,
            CANONICAL_EVENT_TYPES.AGENT_FAILED,
            {},
            { actor },
          );
        }
      }
      return events;
    }

    if (payloadType === 'agent_message') {
      const author = state.agentPaths.get(trimNonEmpty(payload.author) ?? '');
      // Mensagens enviadas já são registradas pela atividade de colaboração.
      if (author && author !== sessionId) {
        emitMessage(
          `${recordId}:agent-message`,
          author,
          sessionId,
          trimNonEmpty(AGENT_MESSAGE_PAYLOAD_REGEX.exec(text ?? '')?.[1]),
          { id: author, kind: author === parentId ? 'agent' : 'subagent' },
        );
      }
    }
    return events;
  }

  if (recordType !== 'event_msg') {
    return events;
  }

  switch (payloadType) {
    case 'task_started': {
      state.turnOpen = true;
      state.turnFailed = false;
      state.lastPrompt = undefined;
      const mode = trimNonEmpty(payload.collaboration_mode_kind);
      const phase = mode === 'plan' ? 'planning' : 'execution';
      if (mode && phase !== state.phase) {
        state.phase = phase;
        emit(
          `turn:${turnId ?? fallbackId}:phase`,
          CANONICAL_EVENT_TYPES.PHASE_CHANGED,
          { phase },
          { fidelity: 'derived' },
        );
      }
      return events;
    }
    case 'error':
      // Sem `task_complete` depois do erro, este é o único registro da falha.
      if (state.turnOpen && !state.turnFailed) {
        state.turnFailed = true;
        emit(
          `${fallbackId}:error`,
          CANONICAL_EVENT_TYPES.SESSION_FAILED,
          { terminationReason: 'error' },
          { fidelity: 'derived' },
        );
      }
      return events;
    case 'thread_rolled_back':
      emit(`${fallbackId}:rolled-back`, CANONICAL_EVENT_TYPES.SESSION_UPDATED, {
        ...(typeof payload.num_turns === 'number'
          ? { rolledBackTurns: payload.num_turns }
          : {}),
      });
      if (state.turnOpen) {
        closeTurn('rolled-back', turnId);
      }
      return events;
    case 'task_complete':
      state.turnFailed ||= isPlainObject(payload.error);
      closeTurn('turn-finished', turnId);
      return events;
    case 'turn_aborted':
      state.turnFailed = false;
      closeTurn(trimNonEmpty(payload.reason) ?? 'interrupted', turnId);
      return events;
    case 'user_message':
      recordPrompt(payloadType, fallbackId, trimNonEmpty(payload.message));
      return events;
    case 'exec_command_end': {
      const callId = trimNonEmpty(payload.call_id);
      if (callId && typeof payload.exit_code === 'number') {
        recordExecution(
          callId,
          'exec_command',
          { command: payload.command },
          { failed: payload.exit_code !== 0, exitCode: payload.exit_code },
          trimNonEmpty(payload.aggregated_output),
          occurredAt,
          occurredAt,
        );
      }
      return events;
    }
    case 'patch_apply_end': {
      const callId = trimNonEmpty(payload.call_id);
      if (callId && typeof payload.success === 'boolean') {
        recordExecution(
          callId,
          'apply_patch',
          {},
          { failed: !payload.success },
          trimNonEmpty(payload.stdout),
          occurredAt,
          occurredAt,
        );
        if (payload.success) {
          recordFileChanges(callId, payload.changes);
        }
      }
      return events;
    }
    case 'item_completed':
      break;
    default:
      return events;
  }

  const item = isPlainObject(payload.item) ? payload.item : {};
  const itemId = trimNonEmpty(item.id) ?? fallbackId;
  const completedAt = isoFromMillis(payload.completed_at_ms) ?? occurredAt;
  const startedAt = isoFromMillis(payload.started_at_ms) ?? completedAt;

  if (item.type === 'AgentMessage') {
    // As demais mensagens também chegam como `response_item`.
    if (item.delivery === 'async') {
      emitMessage(
        `${itemId}:text`,
        sessionId,
        parentId ?? USER_ID,
        textFromContent(item.content),
      );
    }
  } else if (item.type === 'McpToolCall') {
    const result = isPlainObject(item.result) ? item.result : {};
    recordExecution(
      itemId,
      [trimNonEmpty(item.server), trimNonEmpty(item.tool) ?? 'mcp_tool']
        .filter(Boolean)
        .join('.'),
      parseArguments(item.arguments),
      { failed: item.status !== 'completed' || result.isError === true },
      textFromContent(result.content),
      startedAt,
      completedAt,
    );
  } else if (item.type === 'Extension' || item.type === 'WebSearch') {
    recordExecution(
      itemId,
      trimNonEmpty(item.kind) ?? 'web_search',
      { query: item.query },
      { failed: item.status === 'failed' },
      undefined,
      startedAt,
      completedAt,
    );
  } else if (item.type === 'UserMessage') {
    recordPrompt('UserMessage', itemId, textFromContent(item.content));
  } else if (item.type === 'CommandExecution') {
    recordExecution(
      itemId,
      'exec_command',
      { command: item.command },
      {
        failed: item.status !== 'completed',
        ...(typeof item.exit_code === 'number'
          ? { exitCode: item.exit_code }
          : {}),
      },
      trimNonEmpty(item.aggregated_output),
      startedAt,
      completedAt,
    );
  } else if (item.type === 'FileChange') {
    const succeeded = item.status === 'completed';
    recordExecution(
      itemId,
      'apply_patch',
      {},
      { failed: !succeeded },
      trimNonEmpty(succeeded ? item.stdout : (item.stderr ?? item.stdout)),
      startedAt,
      completedAt,
    );
    if (succeeded) {
      recordFileChanges(itemId, item.changes);
    }
  } else if (item.type === 'CollabAgentToolCall') {
    const prompt = trimNonEmpty(item.prompt);
    const receivers = Array.isArray(item.receiver_thread_ids)
      ? item.receiver_thread_ids
      : [];
    if (prompt && item.status === 'completed') {
      for (const receiver of receivers) {
        const childId = trimNonEmpty(receiver);
        if (childId && childId !== sessionId) {
          emitMessage(
            `${itemId}:message:${childId}`,
            sessionId,
            childId,
            prompt,
          );
        }
      }
    }
  } else if (item.type === 'SubAgentActivity') {
    const childId = trimNonEmpty(item.agent_thread_id);
    const childPath = trimNonEmpty(item.agent_path);
    if (!childId || childId === sessionId) {
      return events;
    }
    if (childPath) {
      state.agentPaths.set(childPath, childId);
    }
    if (item.kind === 'started' || item.kind === 'interacted') {
      // O texto enviado fica cifrado no rollout; registra-se só a existência da mensagem.
      emitMessage(`${itemId}:message`, sessionId, childId, undefined);
    } else if (item.kind === 'completed') {
      emit(
        `${itemId}:subagent-completed`,
        CANONICAL_EVENT_TYPES.AGENT_COMPLETED,
        {},
        { actor: { id: childId, kind: 'subagent' } },
      );
    }
  }
  return events;
}

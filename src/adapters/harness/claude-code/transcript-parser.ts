import { isRelayedUserMessage } from '../../../core/domain/message-text';
import { deriveSessionTitleFromPrompt } from '../../../core/domain/session-turns';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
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
import { readTokenUsage } from '../transcript/usage';

export const CLAUDE_CODE_ADAPTER_VERSION = '0.2.0';

const USER_ID = 'user';
const SYNTHETIC_MODEL = '<synthetic>';
const INTERRUPTED_PREFIX = '[Request interrupted by user';
/** Textos que o próprio Claude Code injeta como `user`; não são prompts digitados. */
const HARNESS_TEXT_REGEX =
  /^<(?:task-notification|local-command-stdout|local-command-stderr|local-command-caveat|bash-input|bash-stdout|bash-stderr|system-reminder)\b/;
const COMMAND_NAME_REGEX = /<command-name>([^<]+)<\/command-name>/;
const COMMAND_ARGS_REGEX = /<command-args>([\s\S]*?)<\/command-args>/;
const DELEGATION_TOOLS = new Set(['Agent', 'Task']);
/** Ferramenta pela qual o subagente entrega a resposta final a quem o chamou. */
const HANDBACK_TOOL = 'SubagentHandback';
/** Origens de `user` que não foram digitadas pela pessoa. */
const NON_HUMAN_ORIGINS = new Set([
  'peer',
  'task-notification',
  'auto-continuation',
]);
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const DETAILED_ARG_KEYS = [
  'command',
  'description',
  'file_path',
  'notebook_path',
  'path',
  'pattern',
  'query',
  'url',
  'skill',
  'subagent_type',
  'to',
] as const;

interface OpenToolCall {
  readonly toolName: string;
  readonly startedAt: string;
  readonly filePath?: string;
}

export interface ClaudeCodeState {
  readonly openTools: Map<string, OpenToolCall>;
  started: boolean;
  /** O primeiro prompt já passou; os seguintes não renomeiam a sessão. */
  titled: boolean;
  /** O modelo já respondeu com texto depois da última ferramenta ou prompt. */
  answered: boolean;
  /** A última ferramenta já devolveu o resultado e nada novo foi pedido depois. */
  toolsReturned: boolean;
  turnClosed: boolean;
  /** O último encerramento foi um erro da API; uma nova resposta indica recuperação. */
  failed: boolean;
  /** Comando `/nome` à espera da linha seguinte, que revela se ele é só local. */
  pendingCommand?: { readonly raw: unknown; readonly lineNumber: number };
  phase: 'planning' | 'execution';
}

export function createClaudeCodeState(): ClaudeCodeState {
  return {
    openTools: new Map(),
    started: false,
    titled: false,
    answered: false,
    toolsReturned: false,
    turnClosed: false,
    failed: false,
    phase: 'execution',
  };
}

export function isClaudeCodeTurnFinished(state: ClaudeCodeState): boolean {
  // Turnos de sessões remotas terminam em ferramenta, sem resposta em texto.
  return (state.answered || state.toolsReturned) && state.openTools.size === 0;
}

function contentBlocks(content: unknown): readonly Record<string, unknown>[] {
  if (typeof content === 'string') {
    return [{ type: 'text', text: content }];
  }
  return Array.isArray(content) ? content.filter(isPlainObject) : [];
}

function joinText(content: unknown): string | undefined {
  const text = contentBlocks(content)
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text as string)
    .join('\n');
  return trimNonEmpty(text);
}

/** Permite mostrar o subagente enquanto o Claude Code ainda não criou o transcript dele. */
function describeDelegation(
  input: Record<string, unknown>,
): Record<string, string> {
  const typeName = trimNonEmpty(input.subagent_type);
  return {
    role: trimNonEmpty(input.description) ?? typeName ?? 'subagent',
    ...(typeName ? { typeName } : {}),
  };
}

/** Devolve o prompt digitado (ou o comando `/nome args`); `undefined` para texto do harness. */
function extractUserPrompt(text: string): string | undefined {
  const command = trimNonEmpty(COMMAND_NAME_REGEX.exec(text)?.[1]);
  if (command && text.startsWith('<command-')) {
    const args = trimNonEmpty(COMMAND_ARGS_REGEX.exec(text)?.[1]);
    return args ? `${command} ${args}` : command;
  }
  return HARNESS_TEXT_REGEX.test(text) ? undefined : text;
}

function isCommandRecord(raw: Record<string, unknown>): boolean {
  if (raw.type !== 'user' || !isPlainObject(raw.message)) {
    return false;
  }
  const text = joinText(raw.message.content);
  return Boolean(
    text?.startsWith('<command-') && COMMAND_NAME_REGEX.test(text),
  );
}

/** A saída de um comando local (`/model`, `/plugin`…) mostra que ele não foi ao modelo. */
function isLocalCommandOutput(raw: Record<string, unknown>): boolean {
  if (raw.type === 'system') {
    return raw.subtype === 'local_command';
  }
  return (
    raw.type === 'user' &&
    isPlainObject(raw.message) &&
    (joinText(raw.message.content)?.startsWith('<local-command-std') ?? false)
  );
}

/** Mensagem digitada enquanto o agente trabalhava: fica só no anexo, sem linha `user`. */
function readQueuedMessage(
  raw: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const attachment = isPlainObject(raw.attachment) ? raw.attachment : {};
  if (
    attachment.type !== 'queued_command' ||
    attachment.commandMode !== 'prompt'
  ) {
    return undefined;
  }
  return {
    ...raw,
    type: 'user',
    isMeta: attachment.isMeta,
    origin: attachment.origin,
    message: { content: attachment.prompt },
  };
}

export function parseClaudeCodeRecord(
  raw: unknown,
  state: ClaudeCodeState,
  context: TranscriptRecordContext,
): IngestEventInput[] {
  if (!isPlainObject(raw)) {
    return [];
  }
  const record = raw.type === 'attachment' ? readQueuedMessage(raw) : raw;
  if (
    !record ||
    (record.type !== 'user' &&
      record.type !== 'assistant' &&
      record.type !== 'system')
  ) {
    return [];
  }

  const pending = state.pendingCommand;
  const isLocalOutput = isLocalCommandOutput(record);
  if (!pending || (record.type === 'system' && !isLocalOutput)) {
    return parseConversationRecord(record, state, context);
  }
  state.pendingCommand = undefined;
  if (isLocalOutput) {
    return [];
  }
  return [
    ...translateRecord(pending.raw, state, {
      ...context,
      lineNumber: pending.lineNumber,
    }),
    ...parseConversationRecord(record, state, context),
  ];
}

function parseConversationRecord(
  record: Record<string, unknown>,
  state: ClaudeCodeState,
  context: TranscriptRecordContext,
): IngestEventInput[] {
  if (isCommandRecord(record)) {
    state.pendingCommand = { raw: record, lineNumber: context.lineNumber };
    return [];
  }
  return translateRecord(record, state, context);
}

function translateRecord(
  raw: unknown,
  state: ClaudeCodeState,
  context: TranscriptRecordContext,
): IngestEventInput[] {
  if (!isPlainObject(raw)) {
    return [];
  }
  const { source, projectId, detailProfile, receivedAt, lineNumber } = context;
  const sessionId = source.sessionId;
  const parentId = source.parent?.parentSessionId;
  // Versões antigas embutem linhas de subagentes no transcript principal sem identificar
  // qual agente as produziu; atribuí-las ao agente principal seria incorreto.
  if (raw.isSidechain === true && !source.parent) {
    return [];
  }
  // Uma conversa bifurcada copia o histórico, que já pertence à sessão original.
  const forkedFrom = isPlainObject(raw.forkedFrom)
    ? trimNonEmpty(raw.forkedFrom.sessionId)
    : undefined;
  if (forkedFrom && forkedFrom !== sessionId) {
    return [];
  }

  const message = isPlainObject(raw.message) ? raw.message : {};
  const occurredAt =
    parseOptionalIso(trimNonEmpty(raw.timestamp)) ?? receivedAt;
  const recordId = trimNonEmpty(raw.uuid) ?? `line:${lineNumber}`;
  const rawModel = trimNonEmpty(message.model);
  const model = rawModel === SYNTHETIC_MODEL ? undefined : rawModel;
  const agentActor = {
    id: sessionId,
    ...(model ? { label: model } : {}),
    kind: 'agent' as const,
  };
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
    events.push({
      nativeId: `cc:${sessionId}:${nativeSuffix}`,
      source: {
        harness: 'claude-code',
        adapterVersion: CLAUDE_CODE_ADAPTER_VERSION,
        originalEventType: `transcript:${String(raw.type)}`,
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
      actor: options.actor ?? agentActor,
      type,
      data,
      fidelity: options.fidelity ?? 'native',
    });
  };

  const changePhase = (phase: ClaudeCodeState['phase'], suffix: string) => {
    if (state.phase !== phase) {
      state.phase = phase;
      emit(
        `${suffix}:phase`,
        CANONICAL_EVENT_TYPES.PHASE_CHANGED,
        { phase },
        { fidelity: 'derived' },
      );
    }
  };

  const closeTurn = (terminationReason: string, failed = false) => {
    if (state.turnClosed) {
      return;
    }
    state.turnClosed = true;
    emit(
      `${recordId}:turn-closed`,
      failed
        ? CANONICAL_EVENT_TYPES.SESSION_FAILED
        : CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
      { terminationReason },
      { fidelity: 'derived' },
    );
  };

  const startSession = (title?: string) => {
    if (!state.started) {
      state.started = true;
      emit(
        'session.started',
        CANONICAL_EVENT_TYPES.SESSION_STARTED,
        title ? { title } : {},
        { fidelity: 'derived' },
      );
    } else if (title) {
      emit(
        'session.titled',
        CANONICAL_EVENT_TYPES.SESSION_UPDATED,
        { title },
        { fidelity: 'derived' },
      );
    }
  };

  if (raw.type === 'system') {
    if (raw.subtype === 'turn_duration') {
      closeTurn('turn-finished');
    }
    return events;
  }

  if (raw.type === 'assistant') {
    startSession();
    if (raw.isApiErrorMessage === true) {
      // O erro pode chegar depois do fim do turno ou com ferramentas ainda em execução.
      if (!state.failed) {
        state.turnClosed = false;
        closeTurn('api-error', true);
        state.failed = true;
      }
      return events;
    }
    if (rawModel === SYNTHETIC_MODEL) {
      return events;
    }
    if (state.failed) {
      state.failed = false;
      state.turnClosed = false;
    }

    const rawUsage = isPlainObject(message.usage) ? message.usage : {};
    const usage = readTokenUsage({
      input: rawUsage.input_tokens,
      output: rawUsage.output_tokens,
      cacheRead: rawUsage.cache_read_input_tokens,
      cacheCreation: rawUsage.cache_creation_input_tokens,
    });
    if (usage) {
      // Uma resposta ocupa várias linhas, todas com o mesmo `message.id` e o consumo dela.
      emit(
        `usage:${trimNonEmpty(message.id) ?? recordId}`,
        CANONICAL_EVENT_TYPES.USAGE_REPORTED,
        { ...usage, ...(model ? { model } : {}) },
      );
    }

    const blocks = contentBlocks(message.content);
    let hasText = false;
    blocks.forEach((block, index) => {
      const text = trimNonEmpty(block.text);
      if (block.type === 'text' && text) {
        hasText = true;
        state.answered = true;
        emit(
          `${recordId}:text:${index}`,
          CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          shapeMessageData(
            {
              direction: 'outbound',
              fromAgentId: sessionId,
              toAgentId: parentId ?? USER_ID,
              contentFormat: 'markdown',
            },
            text,
            detailProfile,
          ),
        );
        return;
      }

      const toolUseId = trimNonEmpty(block.id);
      const toolName = trimNonEmpty(block.name);
      if (block.type !== 'tool_use' || !toolUseId || !toolName) {
        return;
      }
      const input = isPlainObject(block.input) ? block.input : {};
      const filePath =
        trimNonEmpty(input.file_path) ?? trimNonEmpty(input.notebook_path);
      state.answered = false;
      state.toolsReturned = false;
      state.turnClosed = false;
      state.openTools.set(toolUseId, {
        toolName,
        startedAt: occurredAt,
        ...(filePath ? { filePath } : {}),
      });
      const shapedInput = shapeToolArgs(
        input,
        detailProfile,
        DETAILED_ARG_KEYS,
      );
      emit(
        `tool:${toolUseId}:started`,
        CANONICAL_EVENT_TYPES.TOOL_STARTED,
        {
          invocationId: toolUseId,
          toolName,
          status: 'running',
          startedAt: occurredAt,
          ...(shapedInput !== undefined ? { input: shapedInput } : {}),
          ...(DELEGATION_TOOLS.has(toolName)
            ? { delegation: describeDelegation(input) }
            : {}),
        },
        { correlationId: toolUseId },
      );

      const recipient =
        toolName === HANDBACK_TOOL
          ? parentId
          : toolName === 'SendMessage'
            ? trimNonEmpty(input.to)
            : undefined;
      if (recipient) {
        emit(
          `tool:${toolUseId}:message`,
          CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
          shapeMessageData(
            {
              direction: 'outbound',
              fromAgentId: sessionId,
              toAgentId: recipient,
              contentFormat: 'markdown',
            },
            trimNonEmpty(input.message),
            detailProfile,
          ),
          { correlationId: toolUseId },
        );
      }
    });

    if (hasText && message.stop_reason === 'end_turn') {
      closeTurn('end-turn');
    }
    return events;
  }

  for (const block of contentBlocks(message.content)) {
    const toolUseId = trimNonEmpty(block.tool_use_id);
    if (block.type !== 'tool_result' || !toolUseId) {
      continue;
    }
    startSession();
    const open = state.openTools.get(toolUseId);
    state.openTools.delete(toolUseId);
    state.toolsReturned = true;
    const failed = block.is_error === true;
    const toolName = open?.toolName ?? 'unknown_tool';
    const outputText = joinText(block.content);
    const output = shapeToolOutput(outputText, detailProfile);
    emit(
      `tool:${toolUseId}:done`,
      failed
        ? CANONICAL_EVENT_TYPES.TOOL_FAILED
        : CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
      {
        invocationId: toolUseId,
        toolName,
        status: failed ? 'failed' : 'succeeded',
        ...(open ? { startedAt: open.startedAt } : {}),
        completedAt: occurredAt,
        ...(output !== undefined ? { output } : {}),
      },
      { correlationId: toolUseId },
    );
    if (failed || !open) {
      continue;
    }
    if (toolName === HANDBACK_TOOL) {
      state.answered = true;
      closeTurn('handback');
    }

    const result = isPlainObject(raw.toolUseResult) ? raw.toolUseResult : {};
    if (FILE_TOOLS.has(toolName) && open.filePath) {
      // Linhas de subagentes não trazem `toolUseResult`; nelas o texto do resultado informa a criação.
      const created =
        toolName === 'Write' &&
        (result.type === 'create' ||
          (outputText?.startsWith('File created successfully') ?? false));
      emit(
        `tool:${toolUseId}:file`,
        created
          ? CANONICAL_EVENT_TYPES.FILE_CREATED
          : CANONICAL_EVENT_TYPES.FILE_MODIFIED,
        {
          path: open.filePath,
          change: created ? 'created' : 'modified',
          source: 'harness',
        },
        { correlationId: toolUseId, fidelity: 'derived' },
      );
    }
    if (toolName === 'EnterPlanMode') {
      changePhase('planning', `tool:${toolUseId}`);
    } else if (toolName === 'ExitPlanMode') {
      changePhase('execution', `tool:${toolUseId}`);
    }

    const childId = trimNonEmpty(result.agentId);
    if (DELEGATION_TOOLS.has(toolName) && childId) {
      emit(
        `tool:${toolUseId}:delegation-prompt`,
        CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
        shapeMessageData(
          {
            direction: 'outbound',
            fromAgentId: sessionId,
            toAgentId: childId,
            contentFormat: 'markdown',
          },
          trimNonEmpty(result.prompt),
          detailProfile,
        ),
        { correlationId: toolUseId, occurredAt: open.startedAt },
      );
      if (result.status === 'completed') {
        const childActor = { id: childId, kind: 'subagent' as const };
        emit(
          `tool:${toolUseId}:delegation-report`,
          CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
          shapeMessageData(
            {
              direction: 'inbound',
              fromAgentId: childId,
              toAgentId: sessionId,
              contentFormat: 'markdown',
            },
            joinText(result.content),
            detailProfile,
          ),
          { actor: childActor, correlationId: toolUseId },
        );
        emit(
          `tool:${toolUseId}:subagent-completed`,
          CANONICAL_EVENT_TYPES.AGENT_COMPLETED,
          {},
          { actor: childActor, correlationId: toolUseId },
        );
      }
    }
  }

  const text = joinText(message.content);
  const origin = isPlainObject(raw.origin) ? raw.origin : {};
  const originKind = trimNonEmpty(origin.kind);
  const isRelay =
    originKind !== undefined &&
    NON_HUMAN_ORIGINS.has(originKind) &&
    !(text && isRelayedUserMessage(text));
  if (isRelay && !raw.isCompactSummary && (state.titled || state.started)) {
    // O agente volta a trabalhar, mas ninguém digitou um novo pedido.
    state.answered = false;
    state.toolsReturned = false;
    state.turnClosed = false;
    const peerId = trimNonEmpty(origin.senderTaskId);
    // A entrega final já está na conversa do próprio subagente.
    if (originKind === 'peer' && peerId && origin.handback !== true) {
      emit(
        `${recordId}:peer`,
        CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
        shapeMessageData(
          {
            direction: 'inbound',
            fromAgentId: peerId,
            toAgentId: sessionId,
            contentFormat: 'markdown',
          },
          trimNonEmpty(origin.body) ?? text,
          detailProfile,
        ),
        { actor: { id: peerId, kind: 'subagent' } },
      );
    }
    return events;
  }
  if (
    // Um aviso interno só é pedido quando repassa o que a pessoa escreveu.
    (raw.isMeta === true && !(text && isRelayedUserMessage(text))) ||
    raw.isCompactSummary === true
  ) {
    return events;
  }
  if (text?.startsWith(INTERRUPTED_PREFIX)) {
    state.openTools.clear();
    closeTurn('interrupted');
    return events;
  }
  const prompt = text ? extractUserPrompt(text) : undefined;
  const hasAttachment = contentBlocks(message.content).some(
    ({ type }) => type === 'image' || type === 'document',
  );
  if (!prompt && (text || !hasAttachment)) {
    return events;
  }

  // Um novo prompt encerra chamadas deixadas em aberto por um turno interrompido.
  state.openTools.clear();
  state.answered = false;
  state.toolsReturned = false;
  state.turnClosed = false;
  state.failed = false;
  const title =
    detailProfile === 'essential' || state.titled || parentId
      ? undefined
      : deriveSessionTitleFromPrompt(prompt);
  startSession(title);
  state.titled = true;
  if (typeof raw.permissionMode === 'string') {
    changePhase(
      raw.permissionMode === 'plan' ? 'planning' : 'execution',
      recordId,
    );
  }
  emit(
    `${recordId}:prompt`,
    CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
    shapeMessageData(
      {
        direction: 'inbound',
        fromAgentId: parentId ?? USER_ID,
        toAgentId: sessionId,
        contentFormat: 'text',
      },
      prompt,
      detailProfile,
    ),
    {
      // Em subagentes, quem escreve o prompt é o agente que delegou.
      actor: parentId ? { id: parentId, kind: 'agent' } : { kind: 'user' },
    },
  );
  return events;
}

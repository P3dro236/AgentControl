import { SESSION_TURN_SEPARATOR } from '../domain/session-turns';
import {
  ACTOR_KINDS,
  type ActorKind,
  CANONICAL_EVENT_TYPES,
  type CanonicalEvent,
  EVENT_FIDELITIES,
  type EventActor,
  type EventFidelity,
  type EventSource,
  HARNESS_SOURCES,
  type HarnessSourceId,
} from './canonical-event';

export interface ValidationIssue {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

export interface ValidatedEventDraft {
  readonly explicitId?: string;
  readonly nativeId?: string;
  readonly schemaVersion: 1;
  readonly source: EventSource;
  readonly projectId: string;
  readonly sessionId?: string;
  readonly occurredAt: string;
  readonly receivedAt: string;
  readonly sequence?: number;
  readonly correlationId?: string;
  readonly causationId?: string;
  readonly actor?: EventActor;
  readonly type: string;
  readonly data: Record<string, unknown>;
  readonly fidelity: EventFidelity;
}

const HARNESS_SET = new Set<string>(HARNESS_SOURCES);
const FIDELITY_SET = new Set<string>(EVENT_FIDELITIES);
const ACTOR_KIND_SET = new Set<string>(ACTOR_KINDS);
const FILE_CHANGE_KINDS = new Set([
  'created',
  'modified',
  'deleted',
  'renamed',
]);
const FILE_CHANGE_SOURCES = new Set(['harness', 'filesystem']);
const TOOL_STATUSES = new Set(['running', 'succeeded', 'failed', 'unknown']);
const MESSAGE_DIRECTIONS = new Set(['outbound', 'inbound']);
const MESSAGE_VISIBILITIES = new Set([
  'full',
  'summary',
  'metadata-only',
  'redacted',
]);
const MESSAGE_FORMATS = new Set(['text', 'markdown', 'structured', 'unknown']);

const ISO_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readOptionalString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  issues: ValidationIssue[],
): string | undefined {
  const raw = obj[key];
  if (raw === undefined) {
    return undefined;
  }
  if (!isNonEmptyString(raw)) {
    issues.push({
      path,
      code: 'INVALID_STRING',
      message: `Campo ${path} deve ser string não vazia quando informado.`,
    });
    return undefined;
  }
  return raw.trim();
}

function parseAndNormalizeIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const match = ISO_TIMESTAMP_REGEX.exec(value);
  if (!match) {
    return undefined;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  // Rejeita datas/horários impossíveis que sofreriam rollover silencioso no Date (ex.: 2026-02-31).
  const calendarCheck = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second),
  );
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return undefined;
  }

  const parsedMs = Date.parse(value);
  if (Number.isNaN(parsedMs)) {
    return undefined;
  }
  return new Date(parsedMs).toISOString();
}

function validateSource(
  raw: unknown,
  issues: ValidationIssue[],
): EventSource | undefined {
  if (!isPlainObject(raw)) {
    issues.push({
      path: 'source',
      code: 'INVALID_OBJECT',
      message: 'Campo source deve ser um objeto.',
    });
    return undefined;
  }

  const harness = raw.harness;
  if (typeof harness !== 'string' || !HARNESS_SET.has(harness)) {
    issues.push({
      path: 'source.harness',
      code: 'INVALID_ENUM',
      message: 'Campo source.harness possui valor não suportado.',
    });
  }

  const adapterVersion = raw.adapterVersion;
  if (!isNonEmptyString(adapterVersion)) {
    issues.push({
      path: 'source.adapterVersion',
      code: 'REQUIRED_STRING',
      message: 'Campo source.adapterVersion é obrigatório.',
    });
  }

  const originalEventType = readOptionalString(
    raw,
    'originalEventType',
    'source.originalEventType',
    issues,
  );
  const sourcePath = readOptionalString(
    raw,
    'sourcePath',
    'source.sourcePath',
    issues,
  );

  if (
    typeof harness === 'string' &&
    HARNESS_SET.has(harness) &&
    isNonEmptyString(adapterVersion)
  ) {
    return {
      harness: harness as HarnessSourceId,
      adapterVersion: adapterVersion.trim(),
      ...(originalEventType !== undefined ? { originalEventType } : {}),
      ...(sourcePath !== undefined ? { sourcePath } : {}),
    };
  }

  return undefined;
}

function validateActor(
  raw: unknown,
  issues: ValidationIssue[],
): EventActor | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!isPlainObject(raw)) {
    issues.push({
      path: 'actor',
      code: 'INVALID_OBJECT',
      message: 'Campo actor deve ser um objeto quando informado.',
    });
    return undefined;
  }

  const kind = raw.kind;
  if (typeof kind !== 'string' || !ACTOR_KIND_SET.has(kind)) {
    issues.push({
      path: 'actor.kind',
      code: 'INVALID_ENUM',
      message: 'Campo actor.kind possui valor inválido.',
    });
    return undefined;
  }

  const id = readOptionalString(raw, 'id', 'actor.id', issues);
  const label = readOptionalString(raw, 'label', 'actor.label', issues);

  return {
    kind: kind as ActorKind,
    ...(id !== undefined ? { id } : {}),
    ...(label !== undefined ? { label } : {}),
  };
}

function readAndTrimOptionalString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  issues: ValidationIssue[],
): void {
  const trimmed = readOptionalString(obj, key, path, issues);
  if (trimmed !== undefined) {
    obj[key] = trimmed;
  }
}

function validateFilePayload(
  data: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  if (!isNonEmptyString(data.path)) {
    issues.push({
      path: 'data.path',
      code: 'REQUIRED_STRING',
      message: 'Eventos de arquivo exigem data.path não vazio.',
    });
  } else {
    data.path = data.path.trim();
  }
  if (typeof data.change !== 'string' || !FILE_CHANGE_KINDS.has(data.change)) {
    issues.push({
      path: 'data.change',
      code: 'INVALID_ENUM',
      message: 'Campo data.change inválido para evento de arquivo.',
    });
  }
  if (
    typeof data.source !== 'string' ||
    !FILE_CHANGE_SOURCES.has(data.source)
  ) {
    issues.push({
      path: 'data.source',
      code: 'INVALID_ENUM',
      message: 'Campo data.source deve ser harness ou filesystem.',
    });
  }
  readAndTrimOptionalString(data, 'previousPath', 'data.previousPath', issues);
  readAndTrimOptionalString(data, 'beforeHash', 'data.beforeHash', issues);
  readAndTrimOptionalString(data, 'afterHash', 'data.afterHash', issues);
}

function validateToolPayload(
  data: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  if (!isNonEmptyString(data.toolName)) {
    issues.push({
      path: 'data.toolName',
      code: 'REQUIRED_STRING',
      message: 'Eventos de ferramenta exigem data.toolName não vazio.',
    });
  } else {
    data.toolName = data.toolName.trim();
  }
  if (typeof data.status !== 'string' || !TOOL_STATUSES.has(data.status)) {
    issues.push({
      path: 'data.status',
      code: 'INVALID_ENUM',
      message: 'Campo data.status inválido para evento de ferramenta.',
    });
  }
  readAndTrimOptionalString(data, 'invocationId', 'data.invocationId', issues);
  if (data.startedAt !== undefined) {
    const normalizedStartedAt = parseAndNormalizeIsoTimestamp(data.startedAt);
    if (!normalizedStartedAt) {
      issues.push({
        path: 'data.startedAt',
        code: 'INVALID_TIMESTAMP',
        message: 'Campo data.startedAt deve ser ISO-8601 válido.',
      });
    } else {
      data.startedAt = normalizedStartedAt;
    }
  }
  if (data.completedAt !== undefined) {
    const normalizedCompletedAt = parseAndNormalizeIsoTimestamp(
      data.completedAt,
    );
    if (!normalizedCompletedAt) {
      issues.push({
        path: 'data.completedAt',
        code: 'INVALID_TIMESTAMP',
        message: 'Campo data.completedAt deve ser ISO-8601 válido.',
      });
    } else {
      data.completedAt = normalizedCompletedAt;
    }
  }
}

function validateDelegatedPayload(
  data: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  if (!isNonEmptyString(data.toAgentId)) {
    issues.push({
      path: 'data.toAgentId',
      code: 'REQUIRED_STRING',
      message: 'Eventos agent.delegated exigem data.toAgentId não vazio.',
    });
  } else {
    data.toAgentId = data.toAgentId.trim();
  }
  readAndTrimOptionalString(data, 'fromAgentId', 'data.fromAgentId', issues);
  readAndTrimOptionalString(data, 'role', 'data.role', issues);
  readAndTrimOptionalString(data, 'typeName', 'data.typeName', issues);
}

function validatePhaseChangedPayload(
  data: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  if (!isNonEmptyString(data.phase)) {
    issues.push({
      path: 'data.phase',
      code: 'REQUIRED_STRING',
      message: 'Eventos phase.changed exigem data.phase não vazio.',
    });
  } else {
    data.phase = data.phase.trim();
  }
}

function validateMessagePayload(
  data: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  if (
    typeof data.direction !== 'string' ||
    !MESSAGE_DIRECTIONS.has(data.direction)
  ) {
    issues.push({
      path: 'data.direction',
      code: 'INVALID_ENUM',
      message: 'Campo data.direction deve ser outbound ou inbound.',
    });
  }
  if (
    typeof data.visibility !== 'string' ||
    !MESSAGE_VISIBILITIES.has(data.visibility)
  ) {
    issues.push({
      path: 'data.visibility',
      code: 'INVALID_ENUM',
      message: 'Campo data.visibility inválido para mensagem.',
    });
  }
  if (
    data.contentFormat !== undefined &&
    (typeof data.contentFormat !== 'string' ||
      !MESSAGE_FORMATS.has(data.contentFormat))
  ) {
    issues.push({
      path: 'data.contentFormat',
      code: 'INVALID_ENUM',
      message: 'Campo data.contentFormat inválido.',
    });
  }
  if (data.content !== undefined && typeof data.content !== 'string') {
    issues.push({
      path: 'data.content',
      code: 'INVALID_STRING',
      message: 'Campo data.content deve ser string.',
    });
  }
  if (data.summary !== undefined && typeof data.summary !== 'string') {
    issues.push({
      path: 'data.summary',
      code: 'INVALID_STRING',
      message: 'Campo data.summary deve ser string.',
    });
  }
  readAndTrimOptionalString(data, 'messageId', 'data.messageId', issues);
  readAndTrimOptionalString(data, 'fromAgentId', 'data.fromAgentId', issues);
  readAndTrimOptionalString(data, 'toAgentId', 'data.toAgentId', issues);
}

const TOKEN_COUNT_FIELDS = [
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheCreationTokens',
] as const;

function validateUsagePayload(
  data: Record<string, unknown>,
  issues: ValidationIssue[],
): void {
  for (const field of TOKEN_COUNT_FIELDS) {
    if (!Number.isSafeInteger(data[field]) || Number(data[field]) < 0) {
      issues.push({
        path: `data.${field}`,
        code: 'INVALID_INTEGER',
        message: `Campo data.${field} deve ser um inteiro maior ou igual a zero.`,
      });
    }
  }
  readAndTrimOptionalString(data, 'model', 'data.model', issues);
}

const KNOWN_PAYLOAD_VALIDATORS = new Map<
  string,
  (data: Record<string, unknown>, issues: ValidationIssue[]) => void
>([
  [CANONICAL_EVENT_TYPES.FILE_CREATED, validateFilePayload],
  [CANONICAL_EVENT_TYPES.FILE_MODIFIED, validateFilePayload],
  [CANONICAL_EVENT_TYPES.FILE_DELETED, validateFilePayload],
  [CANONICAL_EVENT_TYPES.FILE_RENAMED, validateFilePayload],
  [CANONICAL_EVENT_TYPES.TOOL_STARTED, validateToolPayload],
  [CANONICAL_EVENT_TYPES.TOOL_COMPLETED, validateToolPayload],
  [CANONICAL_EVENT_TYPES.TOOL_FAILED, validateToolPayload],
  [CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT, validateMessagePayload],
  [CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED, validateMessagePayload],
  [CANONICAL_EVENT_TYPES.AGENT_DELEGATED, validateDelegatedPayload],
  [CANONICAL_EVENT_TYPES.PHASE_CHANGED, validatePhaseChangedPayload],
  [CANONICAL_EVENT_TYPES.USAGE_REPORTED, validateUsagePayload],
]);

export function validateIngestEventInput(
  raw: unknown,
  defaultReceivedAt?: string,
): ValidationResult<ValidatedEventDraft> {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      issues: [
        {
          path: '$',
          code: 'INVALID_OBJECT',
          message: 'Evento deve ser um objeto JSON.',
        },
      ],
    };
  }

  const issues: ValidationIssue[] = [];

  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) {
    issues.push({
      path: 'schemaVersion',
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Versão de schema não suportada: ${String(raw.schemaVersion)}.`,
    });
  }

  const explicitId = readOptionalString(raw, 'id', 'id', issues);
  if (explicitId?.includes(SESSION_TURN_SEPARATOR)) {
    issues.push({
      path: 'id',
      code: 'RESERVED_SEPARATOR',
      message: `Campo id não pode conter o separador reservado ${SESSION_TURN_SEPARATOR}.`,
    });
  }
  const nativeId = readOptionalString(raw, 'nativeId', 'nativeId', issues);
  const source = validateSource(raw.source, issues);

  const projectId = raw.projectId;
  if (!isNonEmptyString(projectId)) {
    issues.push({
      path: 'projectId',
      code: 'REQUIRED_STRING',
      message: 'Campo projectId é obrigatório.',
    });
  }

  const sessionId = readOptionalString(raw, 'sessionId', 'sessionId', issues);
  if (sessionId?.includes(SESSION_TURN_SEPARATOR)) {
    issues.push({
      path: 'sessionId',
      code: 'RESERVED_SEPARATOR',
      message: `Campo sessionId não pode conter o separador reservado ${SESSION_TURN_SEPARATOR}.`,
    });
  }

  const occurredAt = parseAndNormalizeIsoTimestamp(raw.occurredAt);
  if (!occurredAt) {
    issues.push({
      path: 'occurredAt',
      code: 'INVALID_TIMESTAMP',
      message: 'Campo occurredAt deve ser um timestamp ISO-8601 válido.',
    });
  }

  const receivedAt = parseAndNormalizeIsoTimestamp(
    raw.receivedAt ?? defaultReceivedAt,
  );
  if (!receivedAt) {
    issues.push({
      path: 'receivedAt',
      code: 'INVALID_TIMESTAMP',
      message: 'Campo receivedAt deve ser um timestamp ISO-8601 válido.',
    });
  }

  let sequence: number | undefined;
  if (raw.sequence !== undefined) {
    if (
      typeof raw.sequence !== 'number' ||
      !Number.isInteger(raw.sequence) ||
      raw.sequence < 0
    ) {
      issues.push({
        path: 'sequence',
        code: 'INVALID_INTEGER',
        message: 'Campo sequence deve ser um inteiro maior ou igual a zero.',
      });
    } else {
      sequence = raw.sequence;
    }
  }

  const correlationId = readOptionalString(
    raw,
    'correlationId',
    'correlationId',
    issues,
  );
  const causationId = readOptionalString(
    raw,
    'causationId',
    'causationId',
    issues,
  );
  const actor = validateActor(raw.actor, issues);

  const type = raw.type;
  const normalizedType = isNonEmptyString(type) ? type.trim() : undefined;
  if (!normalizedType) {
    issues.push({
      path: 'type',
      code: 'REQUIRED_STRING',
      message: 'Campo type é obrigatório.',
    });
  }

  const data = raw.data;
  const clonedData = isPlainObject(data) ? { ...data } : undefined;
  if (!clonedData) {
    issues.push({
      path: 'data',
      code: 'INVALID_OBJECT',
      message: 'Campo data deve ser um objeto.',
    });
  } else if (normalizedType) {
    const payloadValidator = KNOWN_PAYLOAD_VALIDATORS.get(normalizedType);
    payloadValidator?.(clonedData, issues);
  }

  const fidelity = raw.fidelity;
  if (typeof fidelity !== 'string' || !FIDELITY_SET.has(fidelity)) {
    issues.push({
      path: 'fidelity',
      code: 'INVALID_ENUM',
      message: 'Campo fidelity deve ser native, derived ou inferred.',
    });
  }

  if (
    issues.length > 0 ||
    !source ||
    !isNonEmptyString(projectId) ||
    !occurredAt ||
    !receivedAt ||
    !normalizedType ||
    !clonedData ||
    typeof fidelity !== 'string' ||
    !FIDELITY_SET.has(fidelity)
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      ...(explicitId !== undefined ? { explicitId } : {}),
      ...(nativeId !== undefined ? { nativeId } : {}),
      schemaVersion: 1,
      source,
      projectId: projectId.trim(),
      ...(sessionId !== undefined ? { sessionId } : {}),
      occurredAt,
      receivedAt,
      ...(sequence !== undefined ? { sequence } : {}),
      ...(correlationId !== undefined ? { correlationId } : {}),
      ...(causationId !== undefined ? { causationId } : {}),
      ...(actor !== undefined ? { actor } : {}),
      type: normalizedType,
      data: clonedData,
      fidelity: fidelity as EventFidelity,
    },
  };
}

export function validateCanonicalEvent(
  raw: unknown,
): ValidationResult<CanonicalEvent> {
  const result = validateIngestEventInput(raw);
  if (!result.ok) {
    return result;
  }

  const { explicitId, nativeId: _nativeId, ...rest } = result.value;
  if (!explicitId) {
    return {
      ok: false,
      issues: [
        {
          path: 'id',
          code: 'REQUIRED_STRING',
          message: 'Campo id é obrigatório em CanonicalEvent.',
        },
      ],
    };
  }

  return {
    ok: true,
    value: {
      id: explicitId,
      ...rest,
    },
  };
}

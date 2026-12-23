import type { SessionRecord, SessionStatus } from '../domain/session';
import {
  applyPrivacyFilter,
  buildDeduplicationKey,
  CANONICAL_EVENT_TYPES,
  type CanonicalEvent,
  deriveEventId,
  type HashFunction,
  maskSecretsInRecord,
  type PrivacyFilterConfig,
  type ValidationIssue,
  validateIngestEventInput,
} from '../events';
import type {
  IngestionCursor,
  PersistencePort,
} from '../ports/persistence-port';

export interface RejectedEventRecord {
  readonly index: number;
  readonly issues: readonly ValidationIssue[];
}

export interface IngestBatchResult {
  readonly acceptedCount: number;
  readonly duplicateCount: number;
  readonly rejected: readonly RejectedEventRecord[];
}

export interface IngestBatchOptions {
  readonly cursor?: IngestionCursor;
}

function minIso(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

function maxIso(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

function resolveSessionTitle(
  event: CanonicalEvent,
  redactMessageContent: boolean,
): string | undefined {
  if (redactMessageContent) {
    return undefined;
  }
  const title = event.data.title;
  return typeof title === 'string' && title.trim().length > 0
    ? title.trim()
    : undefined;
}

function createInitialSession(
  event: CanonicalEvent,
  nowIso: string,
  redactMessageContent: boolean,
): SessionRecord {
  const sessionId = event.sessionId;
  if (!sessionId) {
    throw new Error('sessionId obrigatório ao criar sessão.');
  }

  const isStart = event.type === CANONICAL_EVENT_TYPES.SESSION_STARTED;
  const isCompleted = event.type === CANONICAL_EVENT_TYPES.SESSION_COMPLETED;
  const isFailed = event.type === CANONICAL_EVENT_TYPES.SESSION_FAILED;
  const status: SessionStatus = isCompleted
    ? 'completed'
    : isFailed
      ? 'failed'
      : 'running';
  const title = resolveSessionTitle(event, redactMessageContent);

  return {
    id: sessionId,
    projectId: event.projectId,
    harness: event.source.harness,
    ...(title !== undefined ? { title } : {}),
    status,
    ...(isStart ? { startedAt: event.occurredAt } : {}),
    ...(isCompleted || isFailed ? { endedAt: event.occurredAt } : {}),
    observedLate: !isStart,
    firstEventAt: event.occurredAt,
    lastEventAt: event.occurredAt,
    eventCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function isSessionResumeEvent(event: CanonicalEvent): boolean {
  if (
    event.type === CANONICAL_EVENT_TYPES.SESSION_STARTED ||
    event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED ||
    event.type === CANONICAL_EVENT_TYPES.AGENT_STARTED ||
    event.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED
  ) {
    return true;
  }
  return (
    event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED &&
    event.actor?.kind === 'user'
  );
}

function canReopenSession(
  status: SessionStatus,
  startedAt: string | undefined,
  endedAt: string | undefined,
  event: CanonicalEvent,
): boolean {
  if (
    (status !== 'completed' && status !== 'failed') ||
    endedAt === undefined ||
    !isSessionResumeEvent(event)
  ) {
    return false;
  }
  const eventMs = Date.parse(event.occurredAt);
  const endedMs = Date.parse(endedAt);
  if (eventMs > endedMs) {
    return true;
  }
  // Retomada no mesmo segundo (comum em transcripts com precisão de 1s):
  // aceita novo prompt de usuário posterior ao step 0 ou session.started posterior ao início.
  if (eventMs === endedMs) {
    if (
      event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED &&
      event.actor?.kind === 'user' &&
      (event.sequence === undefined || event.sequence > 0)
    ) {
      return true;
    }
    if (
      event.type === CANONICAL_EVENT_TYPES.SESSION_STARTED &&
      startedAt !== undefined &&
      eventMs > Date.parse(startedAt)
    ) {
      return true;
    }
  }
  return false;
}

function applyEventToSession(
  session: SessionRecord,
  event: CanonicalEvent,
  nowIso: string,
  redactMessageContent: boolean,
): SessionRecord {
  let status = session.status;
  let startedAt = session.startedAt;
  let endedAt = session.endedAt;
  let observedLate = session.observedLate;
  const title =
    resolveSessionTitle(event, redactMessageContent) ?? session.title;

  if (event.type === CANONICAL_EVENT_TYPES.SESSION_STARTED) {
    startedAt = startedAt
      ? minIso(startedAt, event.occurredAt)
      : event.occurredAt;
    observedLate = false;
  }

  if (event.type === CANONICAL_EVENT_TYPES.SESSION_COMPLETED) {
    const isLatestEnough =
      Date.parse(event.occurredAt) >= Date.parse(session.lastEventAt);
    if (isLatestEnough) {
      status = 'completed';
      endedAt = endedAt ? maxIso(endedAt, event.occurredAt) : event.occurredAt;
    }
  } else if (event.type === CANONICAL_EVENT_TYPES.SESSION_FAILED) {
    const isLatestEnough =
      Date.parse(event.occurredAt) >= Date.parse(session.lastEventAt);
    if (isLatestEnough) {
      status = 'failed';
      endedAt = endedAt ? maxIso(endedAt, event.occurredAt) : event.occurredAt;
    }
  } else if (canReopenSession(status, startedAt, endedAt, event)) {
    // Novo turno real na mesma conversa após encerramento anterior volta a sessão para running.
    status = 'running';
    endedAt = undefined;
  }

  const { endedAt: _prevEndedAt, ...baseSession } = session;
  return {
    ...baseSession,
    ...(title !== undefined ? { title } : {}),
    status,
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(endedAt !== undefined ? { endedAt } : {}),
    observedLate,
    firstEventAt: minIso(session.firstEventAt, event.occurredAt),
    lastEventAt: maxIso(session.lastEventAt, event.occurredAt),
    eventCount: session.eventCount + 1,
    updatedAt: nowIso,
  };
}

export class IngestEventsUseCase {
  readonly #persistence: PersistencePort;
  readonly #hashFn: HashFunction;
  readonly #privacy: PrivacyFilterConfig;
  readonly #now: () => Date;

  constructor(
    persistence: PersistencePort,
    hashFn: HashFunction,
    privacy: PrivacyFilterConfig = {},
    now: () => Date = () => new Date(),
  ) {
    this.#persistence = persistence;
    this.#hashFn = hashFn;
    this.#privacy = privacy;
    this.#now = now;
  }

  execute(
    rawEvents: readonly unknown[],
    options: IngestBatchOptions = {},
  ): IngestBatchResult {
    const nowIso = this.#now().toISOString();
    const rejected: RejectedEventRecord[] = [];
    const prepared: Array<{
      readonly index: number;
      readonly event: CanonicalEvent;
      readonly dedupKey: string;
    }> = [];

    for (let index = 0; index < rawEvents.length; index += 1) {
      const validation = validateIngestEventInput(rawEvents[index], nowIso);
      if (!validation.ok) {
        rejected.push({ index, issues: validation.issues });
        continue;
      }

      // Calcula a chave de deduplicação antes do filtro de privacidade para evitar
      // colisões entre eventos distintos cujos campos sensíveis serão removidos.
      const dedupKey = buildDeduplicationKey(validation.value, this.#hashFn);
      const id = deriveEventId(
        dedupKey,
        validation.value.explicitId,
        this.#hashFn,
      );
      const sanitized = applyPrivacyFilter(
        {
          ...validation.value,
          data: maskSecretsInRecord(validation.value.data),
        },
        this.#privacy,
      );
      const { explicitId: _id, nativeId: _nativeId, ...rest } = sanitized;

      prepared.push({
        index,
        event: { id, ...rest },
        dedupKey,
      });
    }

    if (prepared.length === 0 && !options.cursor) {
      return { acceptedCount: 0, duplicateCount: 0, rejected };
    }

    let acceptedCount = 0;
    let duplicateCount = 0;

    this.#persistence.runInTransaction(() => {
      for (const { index, event, dedupKey } of prepared) {
        let existingSession: SessionRecord | null = null;
        let createdSessionInThisStep = false;

        if (event.sessionId) {
          existingSession = this.#persistence.sessions.findById(
            event.sessionId,
          );
          if (existingSession) {
            if (existingSession.projectId !== event.projectId) {
              rejected.push({
                index,
                issues: [
                  {
                    path: 'sessionId',
                    code: 'SESSION_PROJECT_MISMATCH',
                    message:
                      'Sessão informada pertence a outro projeto registrado.',
                  },
                ],
              });
              continue;
            }
          } else if (event.type === CANONICAL_EVENT_TYPES.USAGE_REPORTED) {
            // Sem sessão não há a quem atribuir o consumo; ele não cria uma.
            continue;
          } else {
            existingSession = createInitialSession(
              event,
              nowIso,
              this.#privacy.redactMessageContent === true,
            );
            this.#persistence.sessions.save(existingSession);
            createdSessionInThisStep = true;
          }
        }

        // Consumo tem tabela própria: não é atividade e não conta como evento da sessão. A mesma
        // resposta pode chegar repetida em várias linhas, o que não é uma duplicata a relatar.
        if (event.type === CANONICAL_EVENT_TYPES.USAGE_REPORTED) {
          if (this.#persistence.usage.record(event, dedupKey)) {
            acceptedCount += 1;
          }
          continue;
        }

        const inserted = this.#persistence.events.insertIfAbsent(
          event,
          dedupKey,
        );
        if (!inserted) {
          if (createdSessionInThisStep && existingSession) {
            this.#persistence.sessions.deleteById(existingSession.id);
          }
          duplicateCount += 1;
          continue;
        }

        acceptedCount += 1;
        if (existingSession) {
          const updated = applyEventToSession(
            existingSession,
            event,
            nowIso,
            this.#privacy.redactMessageContent === true,
          );
          this.#persistence.sessions.save(updated);
        }
      }

      if (options.cursor) {
        this.#persistence.cursors.save(options.cursor);
      }
    });

    return { acceptedCount, duplicateCount, rejected };
  }
}

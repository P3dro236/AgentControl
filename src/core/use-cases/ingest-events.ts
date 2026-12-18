import type { SessionRecord, SessionStatus } from '../domain/session';
import {
  applyPrivacyFilter,
  buildDeduplicationKey,
  CANONICAL_EVENT_TYPES,
  type CanonicalEvent,
  deriveEventId,
  type HashFunction,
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

function resolveSessionTitle(event: CanonicalEvent): string | undefined {
  const title = event.data.title;
  return typeof title === 'string' && title.trim().length > 0
    ? title.trim()
    : undefined;
}

function createInitialSession(
  event: CanonicalEvent,
  nowIso: string,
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
  const title = resolveSessionTitle(event);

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

function applyEventToSession(
  session: SessionRecord,
  event: CanonicalEvent,
  nowIso: string,
): SessionRecord {
  let status = session.status;
  let startedAt = session.startedAt;
  let endedAt = session.endedAt;
  let observedLate = session.observedLate;
  const title = resolveSessionTitle(event) ?? session.title;

  if (event.type === CANONICAL_EVENT_TYPES.SESSION_STARTED) {
    startedAt = startedAt
      ? minIso(startedAt, event.occurredAt)
      : event.occurredAt;
    observedLate = false;
  } else if (event.type === CANONICAL_EVENT_TYPES.SESSION_COMPLETED) {
    status = 'completed';
    endedAt = endedAt ? maxIso(endedAt, event.occurredAt) : event.occurredAt;
  } else if (event.type === CANONICAL_EVENT_TYPES.SESSION_FAILED) {
    status = 'failed';
    endedAt = endedAt ? maxIso(endedAt, event.occurredAt) : event.occurredAt;
  }

  return {
    ...session,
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
      readonly event: CanonicalEvent;
      readonly dedupKey: string;
    }> = [];

    for (let index = 0; index < rawEvents.length; index += 1) {
      const validation = validateIngestEventInput(rawEvents[index], nowIso);
      if (!validation.ok) {
        rejected.push({ index, issues: validation.issues });
        continue;
      }

      const sanitized = applyPrivacyFilter(validation.value, this.#privacy);
      const dedupKey = buildDeduplicationKey(sanitized, this.#hashFn);
      const id = deriveEventId(dedupKey, sanitized.explicitId, this.#hashFn);
      const { explicitId: _id, nativeId: _nativeId, ...rest } = sanitized;

      prepared.push({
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
      for (const { event, dedupKey } of prepared) {
        let existingSession: SessionRecord | null = null;
        if (event.sessionId) {
          existingSession = this.#persistence.sessions.findById(
            event.sessionId,
          );
          if (!existingSession) {
            existingSession = createInitialSession(event, nowIso);
            this.#persistence.sessions.save(existingSession);
          }
        }

        const inserted = this.#persistence.events.insertIfAbsent(
          event,
          dedupKey,
        );
        if (!inserted) {
          duplicateCount += 1;
          continue;
        }

        acceptedCount += 1;
        if (existingSession) {
          const updated = applyEventToSession(existingSession, event, nowIso);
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

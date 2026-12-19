import type { ValidatedEventDraft } from './validator';

export type HashFunction = (input: string) => string;

const MAX_CANONICAL_JSON_DEPTH = 32;

function normalizeForCanonicalJson(
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (depth >= MAX_CANONICAL_JSON_DEPTH || seen.has(value)) {
    return '[truncated]';
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) =>
        item === undefined
          ? null
          : normalizeForCanonicalJson(item, seen, depth + 1),
      );
    }

    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const normalized: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const entry = record[key];
      if (entry !== undefined) {
        normalized[key] = normalizeForCanonicalJson(entry, seen, depth + 1);
      }
    }
    return normalized;
  } finally {
    seen.delete(value);
  }
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(normalizeForCanonicalJson(value, new WeakSet(), 0));
}

export function buildDeduplicationKey(
  draft: ValidatedEventDraft,
  hashFn: HashFunction,
): string {
  const sessionSegment = draft.sessionId ?? '';
  const preferredNativeId = draft.nativeId ?? draft.explicitId;

  if (preferredNativeId) {
    return `native:${JSON.stringify([
      draft.source.harness,
      draft.projectId,
      sessionSegment,
      preferredNativeId,
    ])}`;
  }

  const payloadHash = hashFn(
    canonicalJsonStringify({
      type: draft.type,
      originalEventType: draft.source.originalEventType,
      sourcePath: draft.source.sourcePath,
      actor: draft.actor,
      correlationId: draft.correlationId,
      causationId: draft.causationId,
      data: draft.data,
    }),
  );

  if (draft.sequence !== undefined) {
    return `derived-seq:${JSON.stringify([
      draft.source.harness,
      draft.projectId,
      sessionSegment,
      draft.sequence,
      payloadHash,
    ])}`;
  }

  // Timestamp nunca é chave isolada; atua apenas como desempate determinístico
  // quando nem nativeId nem sequence estão disponíveis (ex.: filesystem watcher).
  return `derived-occ:${JSON.stringify([
    draft.source.harness,
    draft.projectId,
    sessionSegment,
    draft.occurredAt,
    payloadHash,
  ])}`;
}

export function deriveEventId(
  dedupKey: string,
  explicitId: string | undefined,
  hashFn: HashFunction,
): string {
  if (explicitId) {
    return explicitId;
  }
  return `evt_${hashFn(dedupKey).slice(0, 24)}`;
}

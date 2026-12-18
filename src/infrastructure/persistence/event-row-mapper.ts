import type { PersistedEvent } from '../../core/domain/event-query';
import {
  ACTOR_KINDS,
  type ActorKind,
  type CanonicalEvent,
  EVENT_FIDELITIES,
  type EventActor,
  type EventFidelity,
  HARNESS_SOURCES,
  type HarnessSourceId,
} from '../../core/events/canonical-event';

const HARNESS_SET = new Set<string>(HARNESS_SOURCES);
const FIDELITY_SET = new Set<string>(EVENT_FIDELITIES);
const ACTOR_KIND_SET = new Set<string>(ACTOR_KINDS);

export interface RawEventRow {
  readonly rowid_seq?: unknown;
  readonly id?: unknown;
  readonly dedup_key?: unknown;
  readonly schema_version?: unknown;
  readonly project_id?: unknown;
  readonly session_id?: unknown;
  readonly harness?: unknown;
  readonly adapter_version?: unknown;
  readonly original_event_type?: unknown;
  readonly source_path?: unknown;
  readonly occurred_at?: unknown;
  readonly received_at?: unknown;
  readonly sequence?: unknown;
  readonly correlation_id?: unknown;
  readonly causation_id?: unknown;
  readonly actor_id?: unknown;
  readonly actor_label?: unknown;
  readonly actor_kind?: unknown;
  readonly type?: unknown;
  readonly data_json?: unknown;
  readonly fidelity?: unknown;
}

export interface MapEventRowOptions {
  readonly tolerateInvalidJson?: boolean;
}

function parseActor(
  row: RawEventRow,
  tolerateInvalidJson: boolean,
): EventActor | undefined {
  if (row.actor_kind === null || row.actor_kind === undefined) {
    return undefined;
  }
  if (
    typeof row.actor_kind !== 'string' ||
    !ACTOR_KIND_SET.has(row.actor_kind)
  ) {
    if (tolerateInvalidJson) {
      return undefined;
    }
    throw new Error('Registro invalido: actor_kind desconhecido em events.');
  }
  return {
    kind: row.actor_kind as ActorKind,
    ...(typeof row.actor_id === 'string' ? { id: row.actor_id } : {}),
    ...(typeof row.actor_label === 'string' ? { label: row.actor_label } : {}),
  };
}

export function mapPersistedEventRow(
  row: RawEventRow,
  options: MapEventRowOptions = {},
): PersistedEvent {
  if (
    typeof row.rowid_seq !== 'number' ||
    typeof row.id !== 'string' ||
    typeof row.dedup_key !== 'string' ||
    row.schema_version !== 1 ||
    typeof row.project_id !== 'string' ||
    typeof row.harness !== 'string' ||
    !HARNESS_SET.has(row.harness) ||
    typeof row.adapter_version !== 'string' ||
    typeof row.occurred_at !== 'string' ||
    typeof row.received_at !== 'string' ||
    typeof row.type !== 'string' ||
    typeof row.data_json !== 'string' ||
    typeof row.fidelity !== 'string' ||
    !FIDELITY_SET.has(row.fidelity)
  ) {
    throw new Error('Registro invalido encontrado na tabela events.');
  }

  let data: Record<string, unknown> = {};
  try {
    const parsedData: unknown = JSON.parse(row.data_json);
    if (
      typeof parsedData !== 'object' ||
      parsedData === null ||
      Array.isArray(parsedData)
    ) {
      if (!options.tolerateInvalidJson) {
        throw new Error(
          'Campo data_json invalido encontrado na tabela events.',
        );
      }
    } else {
      data = parsedData as Record<string, unknown>;
    }
  } catch (error) {
    if (!options.tolerateInvalidJson) {
      throw error;
    }
    data = {};
  }

  const actor = parseActor(row, Boolean(options.tolerateInvalidJson));
  const event: CanonicalEvent = {
    id: row.id,
    schemaVersion: 1,
    source: {
      harness: row.harness as HarnessSourceId,
      adapterVersion: row.adapter_version,
      ...(typeof row.original_event_type === 'string'
        ? { originalEventType: row.original_event_type }
        : {}),
      ...(typeof row.source_path === 'string'
        ? { sourcePath: row.source_path }
        : {}),
    },
    projectId: row.project_id,
    ...(typeof row.session_id === 'string'
      ? { sessionId: row.session_id }
      : {}),
    occurredAt: row.occurred_at,
    receivedAt: row.received_at,
    ...(typeof row.sequence === 'number' ? { sequence: row.sequence } : {}),
    ...(typeof row.correlation_id === 'string'
      ? { correlationId: row.correlation_id }
      : {}),
    ...(typeof row.causation_id === 'string'
      ? { causationId: row.causation_id }
      : {}),
    ...(actor !== undefined ? { actor } : {}),
    type: row.type,
    data,
    fidelity: row.fidelity as EventFidelity,
  };

  return {
    rowSeq: row.rowid_seq,
    dedupKey: row.dedup_key,
    event,
  };
}

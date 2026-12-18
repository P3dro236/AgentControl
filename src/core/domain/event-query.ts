import type { CanonicalEvent, EventFidelity } from '../events/canonical-event';

export interface PersistedEvent {
  readonly rowSeq: number;
  readonly dedupKey: string;
  readonly event: CanonicalEvent;
}

export interface EventQueryFilter {
  readonly projectId: string;
  readonly sessionId?: string;
  readonly type?: string;
  readonly fidelity?: EventFidelity;
  readonly afterRowSeq?: number;
  readonly order?: 'asc' | 'desc';
  readonly limit?: number;
}

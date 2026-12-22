import type {
  CanonicalEvent,
  EventFidelity,
  HarnessSourceId,
} from '../events/canonical-event';

export interface PersistedEvent {
  readonly rowSeq: number;
  readonly dedupKey: string;
  readonly event: CanonicalEvent;
}

export interface SessionEventMeta {
  readonly rowSeq: number;
  readonly id: string;
  readonly occurredAt: string;
  readonly sequence?: number;
  readonly type: string;
  readonly actorKind?: string;
}

export interface SessionVisibilityStats {
  readonly hasNonDiagnosticActivity: boolean;
  readonly hasSessionStarted: boolean;
  readonly hasDiagnostic: boolean;
  readonly firstEventType?: string;
  readonly firstEventActorKind?: string;
}

export interface SessionDelegationLink {
  readonly parentSessionId: string;
  readonly childAgentId: string;
  readonly occurredAt?: string;
  readonly sequence?: number;
  readonly rowSeq?: number;
}

export interface EventQueryFilter {
  readonly projectId: string;
  readonly sessionId?: string;
  readonly type?: string;
  readonly fidelity?: EventFidelity;
  readonly harness?: HarnessSourceId;
  readonly afterRowSeq?: number;
  readonly fromOccurredAt?: string;
  readonly toOccurredAt?: string;
  readonly order?: 'asc' | 'desc';
  readonly limit?: number;
}

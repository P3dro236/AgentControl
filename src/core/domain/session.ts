import type { HarnessSourceId } from '../events/canonical-event';

export const SESSION_STATUSES = [
  'running',
  'completed',
  'failed',
  'unknown',
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface SessionRecord {
  readonly id: string;
  readonly projectId: string;
  readonly harness: HarnessSourceId;
  readonly title?: string;
  readonly status: SessionStatus;
  readonly startedAt?: string;
  readonly endedAt?: string;
  readonly observedLate: boolean;
  readonly firstEventAt: string;
  readonly lastEventAt: string;
  readonly eventCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const HARNESS_SOURCES = [
  'antigravity',
  'claude-code',
  'codex',
  'filesystem',
  'agent-control',
] as const;

export type HarnessSourceId = (typeof HARNESS_SOURCES)[number];

export const EVENT_FIDELITIES = ['native', 'derived', 'inferred'] as const;

export type EventFidelity = (typeof EVENT_FIDELITIES)[number];

export const ACTOR_KINDS = [
  'agent',
  'subagent',
  'tool',
  'user',
  'system',
  'unknown',
] as const;

export type ActorKind = (typeof ACTOR_KINDS)[number];

export const CANONICAL_EVENT_TYPES = {
  SESSION_STARTED: 'session.started',
  SESSION_UPDATED: 'session.updated',
  SESSION_COMPLETED: 'session.completed',
  SESSION_FAILED: 'session.failed',
  AGENT_STARTED: 'agent.started',
  AGENT_DELEGATED: 'agent.delegated',
  AGENT_MESSAGE_SENT: 'agent.message.sent',
  AGENT_MESSAGE_RECEIVED: 'agent.message.received',
  AGENT_COMPLETED: 'agent.completed',
  AGENT_FAILED: 'agent.failed',
  TOOL_STARTED: 'tool.started',
  TOOL_COMPLETED: 'tool.completed',
  TOOL_FAILED: 'tool.failed',
  FILE_CREATED: 'file.created',
  FILE_MODIFIED: 'file.modified',
  FILE_DELETED: 'file.deleted',
  FILE_RENAMED: 'file.renamed',
  PHASE_CHANGED: 'phase.changed',
  ADAPTER_DIAGNOSTIC: 'adapter.diagnostic',
  USAGE_REPORTED: 'usage.reported',
} as const;

export type KnownCanonicalEventType =
  (typeof CANONICAL_EVENT_TYPES)[keyof typeof CANONICAL_EVENT_TYPES];

export interface EventSource {
  readonly harness: HarnessSourceId;
  readonly adapterVersion: string;
  readonly originalEventType?: string;
  readonly sourcePath?: string;
}

export interface EventActor {
  readonly id?: string;
  readonly label?: string;
  readonly kind: ActorKind;
}

export interface CanonicalEvent {
  readonly id: string;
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

export type MessageDirection = 'outbound' | 'inbound';
export type MessageContentFormat =
  'text' | 'markdown' | 'structured' | 'unknown';
export type MessageVisibility =
  'full' | 'summary' | 'metadata-only' | 'redacted';

export interface AgentMessage {
  readonly messageId?: string;
  readonly fromAgentId?: string;
  readonly toAgentId?: string;
  readonly direction: MessageDirection;
  readonly content?: string;
  readonly summary?: string;
  readonly contentFormat?: MessageContentFormat;
  readonly visibility: MessageVisibility;
}

export type ToolStatus = 'running' | 'succeeded' | 'failed' | 'unknown';

export interface ToolInvocation {
  readonly invocationId?: string;
  readonly toolName: string;
  readonly input?: unknown;
  readonly output?: unknown;
  readonly status: ToolStatus;
  readonly startedAt?: string;
  readonly completedAt?: string;
}

export type FileChangeKind = 'created' | 'modified' | 'deleted' | 'renamed';
export type FileChangeSource = 'harness' | 'filesystem';

export interface FileChange {
  readonly path: string;
  readonly change: FileChangeKind;
  readonly previousPath?: string;
  readonly source: FileChangeSource;
  readonly beforeHash?: string;
  readonly afterHash?: string;
}

/**
 * Tokens de uma resposta do modelo, como o harness informou. As quatro contagens não se
 * sobrepõem: `inputTokens` exclui o que veio do cache ou foi gravado nele.
 */
export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
}

export interface UsageReport extends TokenUsage {
  readonly model?: string;
}

export interface IngestEventInput {
  readonly id?: string;
  readonly nativeId?: string;
  readonly schemaVersion?: 1;
  readonly source: EventSource;
  readonly projectId: string;
  readonly sessionId?: string;
  readonly occurredAt: string;
  readonly receivedAt?: string;
  readonly sequence?: number;
  readonly correlationId?: string;
  readonly causationId?: string;
  readonly actor?: EventActor;
  readonly type: string;
  readonly data: Record<string, unknown>;
  readonly fidelity: EventFidelity;
}

# Canonical Event Model

Conceptual contract. Validate fields against real logs before freezing the internal API.

```ts
type CanonicalEvent = {
  id: string;
  schemaVersion: 1;
  source: {
    harness: "antigravity" | "claude-code" | "codex" | "filesystem" | "agent-control";
    adapterVersion: string;
    originalEventType?: string;
    sourcePath?: string;
  };
  projectId: string;
  sessionId?: string;
  occurredAt: string;
  receivedAt: string;
  sequence?: number;
  correlationId?: string;
  causationId?: string;
  actor?: { id?: string; label?: string;
    kind: "agent" | "subagent" | "tool" | "user" | "system" | "unknown" };
  type: string;
  data: Record<string, unknown>;
  fidelity: "native" | "derived" | "inferred";
};
```

## Conceptual types
- Session: started, updated, completed, failed.
- Agent: started, delegated, message.sent, message.received, completed, failed.
- Tool: started, completed, failed.
- File: created, modified, deleted, renamed.
- Phase: changed.
- Diagnostic: adapter information.
- Usage: `usage.reported`, one measurement per model response. It goes to the `usage_records` table, not to `events` ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)).

Message:
```ts
type AgentMessage = {
  messageId?: string; fromAgentId?: string; toAgentId?: string;
  direction: "outbound" | "inbound";
  content?: string; summary?: string;
  contentFormat?: "text" | "markdown" | "structured" | "unknown";
  visibility: "full" | "summary" | "metadata-only" | "redacted";
};
```

Tool:
```ts
type ToolInvocation = {
  invocationId?: string; toolName: string; input?: unknown; output?: unknown;
  status: "running" | "succeeded" | "failed" | "unknown";
  startedAt?: string; completedAt?: string;
};
```

File:
```ts
type FileChange = {
  path: string; change: "created" | "modified" | "deleted" | "renamed";
  previousPath?: string; source: "harness" | "filesystem";
  beforeHash?: string; afterHash?: string;
};
```

Usage:
```ts
type UsageReport = {
  model?: string;
  inputTokens: number; outputTokens: number;
  cacheReadTokens: number; cacheCreationTokens: number;
};
```
Input does not include the cache. Without a measurement from the tool there is no event; usage is never estimated.

## Visual relationships
- Agent → agent: delegation/message, with direction and content that can be inspected.
- Agent → tool: invocation; the tool is an auxiliary node.
- Tool → agent: return.
- Phase: state/stage when provided.
- File: associated only when there is an explicit relationship or a justifiable correlation.

## Fidelity
- `native`: emitted by the harness or the file system.
- `derived`: deterministic transformation of native data.
- `inferred`: hypothesis; the UI must label it.
A missing field cannot be filled with invented content. Unavailable is different from empty.

## Deduplication
Prefer the native ID. Without an ID, use a deterministic key made of source, session, sequence and payload hash. A timestamp alone is not a key. Persist out-of-order events and preserve both the time of occurrence and the time of receipt.

## Privacy
Hiding arguments/results must be applied before persistence when configured. Token usage is numeric only and applies to every profile. Cost is calculated on read, with the prices the person entered, and is not stored.

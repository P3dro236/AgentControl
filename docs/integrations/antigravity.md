# Antigravity Integration

Antigravity is the first real Agent Control integration. The technical proof completed in Phase 2 confirmed support through **Lifecycle Hooks** (`<projectRoot>/.agents/hooks.json`) and **local transcripts** (`~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`), recorded in [ADR-0006](../decisions/ADR-0006-antigravity-integration.md).

## Strategy
1. Detect installation directories in `~/.gemini/{antigravity,antigravity-cli,antigravity-ide,config}` (ignoring symlinks).
2. Inspect the real capabilities declared.
3. Generate a preview of the changes (`.agents/hooks.json`, `.bak` backup when applicable, collector script in the Agent Control data directory and an optional rule in the `Diagnostic` profile).
4. Show a warning about the token impact when applicable and ask for **explicit authorization**.
5. Write the `"agent-control-observer"` key to `.agents/hooks.json` while preserving the user's other hooks, without changing the harness's permissions or policies.
6. Incrementally read the hook stream (`<dataDir>/streams/<projectId>/antigravity-hooks.jsonl`) and the transcripts associated with the project's `rootPath`, using cursors persisted in SQLite.
7. Normalize events to the canonical model and record the usage of each response (`input_tokens`, `cache_read_tokens` and `output_tokens`) when the transcript reports it ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)).
8. Keep capturing with the UI closed, because Antigravity itself runs the collector directly, and resume reading by cursor when the app reopens.

## Captured events
Sessions (`SessionStart`, `Stop`, `USER_INPUT` at step 0), agents/subagents and delegations (`invoke_subagent`), text responses (`PLANNER_RESPONSE`), messages sent/received (`send_message`, `[Message] sender=<uuid>`), tools and results (`PLANNER_RESPONSE` + `MODEL:GENERIC`, linked by step number; `PreToolUse` and `PostToolUse` only when there is no transcript), completion of background commands (`[Message] sender=<id>/task-N`), phases (`enter_plan_mode`, `exit_plan_mode`), commands and modified files (`write_file`, `edit_file`).

## Validated detail profiles
- **Essential (`essential`):** status, agents/subagents, delegations, tools (without payloads), phases and files; messages with `visibility: 'metadata-only'`. **Token impact:** none (passive reading).
- **Detailed (`detailed`):** adds truncated message summaries (`visibility: 'summary'`) and summarized tool inputs/outputs. **Token impact:** none (passive reading).
- **Diagnostic (`diagnostic`):** full available payloads (with a safety limit), `PreInvocation`/`PostInvocation` events and the option to install `.agents/rules/agent-control-observability.md`. **Token impact:** the optional rule uses part of Antigravity's rule budget (`20,000` tokens); an explicit warning is shown before it is enabled.

## Sessions in progress
The project of each conversation comes from the folder recorded in `~/.gemini/<product>/conversation_summaries.db`, opened read-only. Without a record, a mention of the `rootPath` at the start of the transcript counts, with an exact path boundary. The project's previous folders count too. When the start (`step_index: 0` / `SessionStart`) cannot be reconstructed, the session is marked `observedLate: true`.

## File maintenance
- The collector is rewritten when the app version changes. The hook stream is replaced after it passes 8 MB, once it has been read.
- When the project folder changes, the hooks move to the new one and leave the old one. Activation fails if the folder does not exist.
- Removal deletes the key, the rule, the collector, the stream, the `.bak` copy when it equals the restored file, and any folders left empty.
- The hooks depend on Node.js. Without it the preview shows a warning: capture continues, but the end of the session is inferred after 2 minutes.

## Acceptance
- Captures a real session/anonymized fixture without invented events.
- Tells agents and subagents apart when IDs exist.
- Shows the request and the response (`agent.message.sent` / `agent.message.received`).
- Associates a tool with the agent when there is an explicit link.
- Persists after closing/reopening and resumes reading by cursor without duplicates.
- Exposes unavailable fields clearly. Without usage in the transcript, the session shows "no data".

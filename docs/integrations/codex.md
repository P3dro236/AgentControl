# Codex Integration

Implemented in Phase 8 through passive reading ([ADR-0013](../decisions/ADR-0013-passive-claude-code-and-codex-capture.md)). Verified with Codex 0.179.0 on Linux.

## Source
`~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`. `CODEX_HOME` replaces `~/.codex`. Compressed records (`.jsonl.zst`) are read too. The first line (`session_meta`) reports the project and, for subagents, the parent session.

## What is captured
| Event | Origin |
|---|---|
| Prompts and responses | user and agent messages |
| Tools and failures | calls and outputs linked by ID; commands run inside `exec` appear as tools of their own |
| Files | changes applied by `apply_patch` (creation, edit, removal and rename) |
| Subagents | metadata of the child session, in both collaboration versions |
| Token usage and model | `token_count`: the session's running total, from which the difference is counted ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)) |
| End of the session | inferred from inactivity |

## Profiles
- **Essential:** metadata, without message or tool text.
- **Detailed:** message and tool summaries.
- **Diagnostic:** payloads available in the records. There is no optional rule and no extra token cost.

## Limitations
- Each cycle examines the 500 most recent Codex records, across all projects, and follows up to 200 from this project (subagents included). Older ones are not imported.
- The tests use real sessions of the tool against a simulated model server. The parser was also checked against real usage records on Windows, read-only.
- The old format (`user_message`, `exec_command_end`, `patch_apply_end`) is supported based on public third-party implementations, without a real run.
- Messages between agents may be encrypted. In that case, only the fact that they existed is recorded.
- When a tool's output does not report success or failure, the state remains unknown.
- Records without `token_count` have no usage data.
- Files changed by terminal commands are not attributed to the agent.

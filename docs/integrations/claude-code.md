# Claude Code Integration

Implemented in Phase 8 through passive reading ([ADR-0013](../decisions/ADR-0013-passive-claude-code-and-codex-capture.md)). Verified with Claude Code 2.1.354 on Linux.

## Source
- Sessions: `~/.claude/projects/<encoded cwd>/<session>.jsonl`. `CLAUDE_CONFIG_DIR` replaces `~/.claude`.
- Subagents: `<session>/subagents/agent-<id>.jsonl` and `agent-<id>.meta.json`, which reports the originating call and the parent agent.

## What is captured
| Event | Origin |
|---|---|
| Prompts and responses | `user` and `assistant` lines |
| Tools and failures | `tool_use` and `tool_result`, linked by ID |
| Files | `Write`, `Edit` and equivalents that completed successfully |
| Subagents, including nested and background ones | the `Agent`/`Task` request, which already shows the waiting subagent, and the subagent's metadata |
| Subagent response | `SubagentHandback` or its last message, also shown in the parent session |
| Token usage and model | `message.usage` and `message.model`, once per response even if it spans several lines ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)) |
| End of the session | inferred from inactivity |

## Profiles
- **Essential:** metadata, without message or tool text.
- **Detailed:** message and tool summaries.
- **Diagnostic:** payloads available in the records. There is no optional rule and no extra token cost.

## Limitations
- Each cycle follows the project's 50 most recent sessions and their subagents; older ones are not imported.
- The tests use real sessions of the tool against a simulated model server. The parser was also checked against real usage records on Windows, read-only.
- Interruption, API errors, plan mode results and subagent files in the old layout are handled, but were not observed in those runs.
- Files changed by terminal commands are not attributed to the agent. The local watcher still records those changes.
- If the user turns off session recording in Claude Code, there is nothing to read.

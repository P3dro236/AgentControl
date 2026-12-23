# Adapter Strategy

Each harness has its own events, formats, commands and capabilities. The core cannot depend on a specific format.

## Responsibilities
- Detect the installation/configuration when that is reliable.
- Present real capabilities.
- Ask for authorization before changing the harness's files.
- Configure or guide the setup of structured logs.
- Read documented local sources.
- Normalize events.
- Expose diagnostics, version and limitations.
- Resume reading after a restart.
- Detect sessions in progress when supported.

## Contract
`HarnessAdapterPort`, in `src/core/ports/adapter-port.ts`:

| Method | Role |
|---|---|
| `detect()` | Reports whether the tool seems to be installed |
| `inspectCapabilities()` | Declares what it can provide |
| `previewConfiguration()` | Shows what will be read or changed, before authorization |
| `applyConfiguration()` | Activates the integration, only with `authorized: true` |
| `syncProject()` | Reads what is new since the last cursor |
| `uninstall()` | Undoes the configuration |
| `handleProjectRelocated()` | Optional; reacts to a change of the project folder |

## Create an adapter
1. Study real records from the tool and note the version. Without a real record, do not declare support.
2. If it writes JSONL transcripts, start from `PassiveTranscriptAdapter` (`src/adapters/harness/transcript/`). `src/adapters/harness/codex/` is a complete example: session discovery and line translation.
3. Add the identifier in `src/core/domain/integration.ts` and in `src/core/events/canonical-event.ts`. The typecheck points out the maps that are missing.
4. Register the adapter in `src/main/bootstrap.ts` and the five channels in `src/shared/ipc/channels.ts`.
5. Create anonymous fixtures in `tests/fixtures/` and cover resuming, truncated lines, unknown types and subagents.
6. Document the source, events, verified version and limitations in `docs/integrations/`.

## Declared capabilities
Sessions, agents/subagents, delegation, messages, tools, phases, commands, files, session in progress and cursor resume. If one is missing, show it as unavailable; never simulate it.

## Structured logs
Documented, versioned, incremental and recoverable format. The user chooses the verbosity. A more detailed level may use more of the harness's tokens; explain this before configuring.

## Installation
Show the changes, back up when applicable, ask for authorization and offer diagnostics/removal. Do not change the harness's policies, permissions or approvals.

## Ways of capturing
- **Antigravity:** hooks and transcripts, with an authorized change to project files ([antigravity.md](antigravity.md)).
- **Claude Code and Codex:** read-only access to local transcripts, without changing files ([claude-code.md](claude-code.md), [codex.md](codex.md)).

## Fidelity
Preserve the origin and classify events as native, derived or inferred. Do not capture full conversations by default; capture only the events that are needed.

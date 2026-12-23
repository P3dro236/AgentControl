# Agent Control — development

This is the `staging` branch, where changes come together before they reach `main`. This README is for people who want to work on the code. To learn about, install and use the app, see the [README on `main`](https://github.com/P3dro236/AgentControl/blob/main/README.md).

Agent Control is a local desktop app that shows what coding agents do. It reads the records of Antigravity, Claude Code and Codex, converts everything into one canonical event and projects the result onto a graph.

## Run it

You need Node.js 22.15 or later and Git. No C++ or Rust compiler is required.

```bash
git clone https://github.com/P3dro236/AgentControl.git
cd AgentControl
git switch staging
npm install
npm run dev
```

Before you open a pull request:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

The full workflow is in [CONTRIBUTING.md](CONTRIBUTING.md). Packaging scripts and environment variables are in [development-and-build.md](docs/operations/development-and-build.md).

**Using an AI agent?** [AGENTS.md](AGENTS.md) has the starting context: code map, rules and writing style. `CLAUDE.md` imports it for Claude Code.

## How it works

```mermaid
flowchart LR
    H["Antigravity, Claude Code and Codex records"] --> A["Adapters"]
    F["Project files"] --> O["Watcher"]
    A --> E["Canonical event"]
    O --> E
    E --> M["Secret masking and deduplication"]
    M --> D[("Local SQLite")]
    D --> P["Graph and history projection"]
    P -->|Typed IPC| U["React interface"]
```

| I want to change | Start with |
|---|---|
| How a tool is read | `src/adapters/harness/` and [adapters.md](docs/integrations/adapters.md) |
| Business rules | `src/core/domain/` and `src/core/use-cases/` |
| The graph | `src/core/domain/session-graph.ts` and `src/modules/graph/` |
| The database | `src/infrastructure/persistence/` |
| Communication with the interface | `src/shared/ipc/`, `src/main/ipc-handlers.ts` and `src/preload/index.ts` |
| Screens | `src/modules/` and `src/app/styles/` |
| Translations | `src/shared/i18n/` |

Architecture decisions are recorded in the [ADRs](docs/README.md#decisions).

## Usage per agent and loops

![Graph with tokens and cost on each agent, and the Usage panel with two suspected loops](docs/assets/screenshots/usage-loops.png)

The app shows how many tokens each agent and each step used, and points out repetitive stretches, such as the same file edited several times with the same error. The images use made-up projects and prices.

- The panel opened from the graph covers only that session. The **Usage** tab shows the total, by period and by project.
- The headline number is new tokens. Context re-read from the cache is shown separately, because it grows with the length of the conversation and not with the request.
- Usage comes from the records the tools already write. Without that data, the session shows "no data".
- Cost is always an estimate and only appears after you enter prices in **Settings > Usage and Loops**. The app does not ship with prices.
- The loop thresholds can be edited in the same place.

![Usage tab with the seven-day total, a chart per day and the breakdown by tool, model and project](docs/assets/screenshots/usage-total.png)

The rules are in [ADR-0015](docs/decisions/ADR-0015-token-usage-and-loop-detection.md). The code starts in `src/core/domain/session-usage.ts` and `src/core/domain/loop-detection.ts`.

## What is left to do

### Good first contributions

| Task | Where |
|---|---|
| Delete the temporary file when closing it fails during an export | `src/infrastructure/filesystem/safe-export-writer.ts` |
| Cover symlinks and directories in the file watcher | `tests/node/file-observer.test.ts` |
| Cover closed input and buffer truncation in the terminal | `tests/node/skills-terminal-runner.test.ts` |
| Translate the "Delegação: ..." summary when the app is in English | `src/core/domain/session-graph.ts` |
| Review the English interface text | `src/shared/i18n/en-US.ts` |

### Larger efforts

| Task | Where |
|---|---|
| Linux packages (`AppImage` and `.deb`) | `electron-builder.yml` |
| Automatic pull request checks on Windows and Linux | `.github/workflows/`, which does not exist yet |
| Split the IPC channel file by domain | `src/main/ipc-handlers.ts` |
| Fully isolate the profile used in tests | `src/main/index.ts` and `src/main/bootstrap.ts` |
| Adapter for another tool | [Create an adapter](docs/integrations/adapters.md#create-an-adapter) |

The full list is in [TODO.md](.agent-control/TODO.md) (in Portuguese).

## What is left to test

- **Packaged app on Linux:** paths, file watcher, terminal, process shutdown and credential vault.
- **Codex with old records:** the format is supported based on third-party implementations, without a real run.
- **Claude Code:** interruption, API errors and plan mode results.
- **New versions of the tools:** the record format is internal to them and can change. The verified versions are in [claude-code.md](docs/integrations/claude-code.md) and [codex.md](docs/integrations/codex.md).
- **Usage and loops:** long, real sessions of the three tools, to tune the default thresholds.
- **Accessibility:** use with a screen reader.

If something fails, open an [issue](https://github.com/P3dro236/AgentControl/issues) with your system, the tool version and the steps. Do not paste real transcripts without removing personal data and keys.

## Roadmap

The order of the phases is in the [roadmap](docs/product/roadmap.md). The [handoff between tools](docs/product/cross-harness-handoff.md) (in Portuguese) was archived: the app observes and does not start sessions.

## License

[MIT](LICENSE)

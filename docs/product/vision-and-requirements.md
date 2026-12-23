# Vision and Requirements

## Problem
Coding agent runs are scattered across interfaces and logs. It is hard to follow delegations, messages back and forth, tools and changed files. Important instructions also get lost between sessions.

## Proposal
Agent Control is a local desktop app to observe harnesses, represent runs as graphs, keep operational memory in Markdown and manage skills.

## Audience and assumptions
- Developers who use coding agents.
- Single-user, open source, free and local-first.
- Windows and Linux.
- Integrations with Antigravity, Claude Code and Codex.
- React + TypeScript; modular monolith.
- Docker is not an initial requirement.

## Functional requirements

### Monitoring
- Monitoring home screen, organized by projects.
- Detect projects and sessions; try to identify sessions already in progress when there is a reliable source.
- Show agents and subagents in the same dynamic graph.
- Visually show messages sent and responses received.
- Tools appear as small nodes connected to the agent that uses them.
- The graph remains after completion.
- Selecting an agent opens a side panel with the available details, tools, messages, files and history.
- Alternative visualizations will be prototyped and selectable in the settings.
- No active agents: dimmed canvas with history beside it.
- Persistent history; no animated replay of old runs.
- Show the project tree, modified files and diffs when versions are available.
- The file watcher complements file events emitted by the harness.
- Commands can be displayed in full or summarized.

### Capture
- Specific adapters convert events to a canonical model.
- Capture through structured logs configured in the harness itself.
- The user chooses the level of detail; more verbose levels may use more tokens.
- Show unavailable capabilities instead of simulating events.
- Capture continues with the UI closed, depending on the local mechanism installed.

### Operational memory
- Global developer context and per-project context.
- The user chooses to store documents inside the project or in a central folder.
- Agent Control creates directories; the harness analyzes the project and creates/updates Markdown.
- Onboarding generates a prompt with the path filled in automatically.
- The harness must check the existing documentation and propose what needs to be saved/changed, with confirmation.
- Agents consult the memory at the start of the work and update it when needed.
- Visual editor and Raw mode; AI-assisted editing with preview/diff.
- Detect inconsistencies between documents and code.

### Skills
- Global and per-project library.
- Create with AI from a free description and an adaptive questionnaire with 3 to 10 questions.
- Questionnaire only on creation; editing uses a direct instruction.
- Preview, edit and confirm before saving.
- Markdown only in the first version.
- Automatic category; create the category folder and the skill folder.
- Move skills between the global and project scopes.
- Editor inspired by VS Code, with visual preview by default and optional Raw.
- Always copy raw Markdown.
- Real terminal for commands such as `npx skills add`.
- Allow sources/repositories chosen by the user.
- Create, edit, duplicate, delete, import and export.
- Avoid conflicts and name/path collisions.

### AI
- The user provides the provider, key and model.
- Offer default models and allow typing the identifier manually.
- Key in the operating system's secure storage.
- AI can edit documents and skills from a natural instruction.

## Non-goals
- Starting sessions or sending tasks to harnesses. The [cross-harness handoff](cross-harness-handoff.md), which proposed revisiting this limit, was archived.
- Approval, execution policy or permission management of our own.
- Replacing the harness's security.
- Remote service, account, telemetry, sync or collaboration.
- A general terminal to control agents.
- Mobile in the first version.

## Non-functional requirements
Offline monitoring; local data; indefinite retention by default; smooth interface; informative animations; Windows/Linux support; explicit privacy when the external API is used.

## Prototype success criteria
Capture a real Antigravity session; normalize agents/messages/tools; present a persistent graph; detect file changes; complete Markdown onboarding; run the build and tests on the target platforms.

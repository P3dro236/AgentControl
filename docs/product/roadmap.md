# Roadmap

Priority: validate that things really work before investing in visual polish.

## Phase 0 — Foundation
- [x] React + TypeScript scaffold.
- [x] Choose the desktop runtime and secure communication between the UI and the local process.
- [x] Define modules, persistence and migrations.
- [x] Set up lint, typecheck, tests and `npm run build`.
**Outcome:** the app starts and compiles locally.

## Phase 1 — Event core
- [x] Canonical contract and runtime validation.
- [x] Incremental ingestion, deduplication and persistence.
- [x] Project/session registry.
- [x] File watcher.
**Outcome:** real events persisted and available to query.

## Phase 2 — Antigravity
- [x] Investigate the supported log/configuration mechanism.
- [x] Assisted configuration and explicit authorization.
- [x] Prompt/configuration for structured logs.
- [x] Detail levels and a warning about possible token cost.
- [x] Sessions in progress, when technically possible.
- [x] Real anonymized fixtures and an end-to-end test.
**Outcome:** real capture, without invented events.

## Phase 3 — Graph
- [x] Graph of agents/subagents.
- [x] Directional messages both ways.
- [x] Auxiliary tool nodes.
- [x] Visual persistence after completion.
- [x] Side inspection panel.
- [x] Prototypes of several selectable layouts.
- [x] Dimmed canvas + history in the empty state.
- [x] File tree and diffs.
**Outcome:** execution that can be understood visually.

## Phase 4 — Memory
- [x] Local or central directory structure.
- [x] Global and per-project context.
- [x] Onboarding prompt that analyzes an existing project.
- [x] The harness confirms changes and writes Markdown.
- [x] Detection of the minimum files.
- [x] Visual/Raw editor and consistency validation.
**Outcome:** persistent memory used by agents.

## Phase 5 — Skills
- [x] Library and scopes.
- [x] VS Code style editor, preview and Raw.
- [x] CRUD, import/export.
- [x] Real terminal and `npx skills add`.
- [x] Moving between scopes and conflict detection.
- [x] Credential store.
**Outcome:** skills managed locally.

## Phase 6 — AI
- [x] Configurable providers/models.
- [x] Adaptive questionnaire with 3–10 questions on creation.
- [x] Markdown generation with review.
- [x] Assisted editing without a questionnaire.
- [x] Show the scope sent to the provider.
**Outcome:** optional AI for skills/documents.

## Phase 7 — History and metrics
- [x] Duration, failures and tools.
- [x] Run comparison.
- [x] Reports and improvement plans.
- [x] Search, filters and volume tests.
**Outcome:** analytical history.

## Phase 8 — Expansion
- [x] Claude Code and Codex adapters.
- [x] Real-time capture and secret masking.
- [x] Interface in Portuguese and English.
- [x] Polish of navigation, typography and interface states.
- [x] Installer, ZIP and portable build for Windows x64.
- [x] Token usage per agent, estimated cost and loop detection.
- [ ] Validation and packages for Linux.
- [ ] Code signing and first published release.
- [ ] Automatic pull request checks.
- [ ] Decide on continuous capture with the interface closed.
**Outcome:** stable distribution.

## Phase 9 — Cross-harness handoff (archived)
Archived on 2026-12-23, with no code in this codebase (DEC-025). The original idea is in [cross-harness-handoff.md](cross-harness-handoff.md) (in Portuguese). The product still does not start sessions.

Do not move ahead for the sake of appearance while the capture and contracts of the previous phase cannot be demonstrated.

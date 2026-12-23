# Agent Control documentation

A map of the product documentation. To get started, read [AGENTS.md](../AGENTS.md) and [CONTRIBUTING.md](../CONTRIBUTING.md). This documentation is the reference for implementation; requirements described as planned must not be presented as existing features.

Documents marked with (PT) are in Portuguese.

## Product
- [Vision and requirements](product/vision-and-requirements.md)
- [Roadmap](product/roadmap.md)
- [Cross-harness handoff (archived)](product/cross-harness-handoff.md) (PT)
- [Pending and deferred items](product/pending.md)

## Architecture
- [Overview](architecture/overview.md)
- [Canonical event model](architecture/event-model.md)
- [Operational memory](architecture/operational-context.md)

## Integrations
- [Adapter strategy](integrations/adapters.md)
- [Antigravity](integrations/antigravity.md)
- [Claude Code](integrations/claude-code.md)
- [Codex](integrations/codex.md)

## Data and security
- [Local persistence](data/local-persistence.md)
- [Privacy and trust boundaries](security/privacy.md)

## Interface
- [Experience and visualization](interface/experience-and-visualization.md)
- [Skills and editor](interface/skills-and-editor.md)

## Engineering
- [Development and build](operations/development-and-build.md)
- [Testing strategy](testing/strategy.md)
- [Startup measurements on Windows](testing/startup-audit.md) (PT)

## Decisions
The decision records are in Portuguese.

- [ADR-0001 — Initial architecture](decisions/ADR-0001-initial-architecture.md)
- [ADR-0002 — Markdown memory](decisions/ADR-0002-markdown-memory.md)
- [ADR-0003 — Observability through the harness](decisions/ADR-0003-harness-observability.md)
- [ADR-0004 — Desktop runtime and secure IPC](decisions/ADR-0004-desktop-runtime-and-ipc.md)
- [ADR-0005 — Local persistence in SQLite](decisions/ADR-0005-local-sqlite-persistence.md)
- [ADR-0006 — Antigravity integration (hooks and transcripts)](decisions/ADR-0006-antigravity-integration.md)
- [ADR-0007 — Graph engine and selectable layouts](decisions/ADR-0007-graph-engine-and-layouts.md)
- [ADR-0008 — File tree and honest diffs](decisions/ADR-0008-file-tree-and-diffs.md)
- [ADR-0009 — Operational memory, Markdown editor and consistency](decisions/ADR-0009-operational-memory-editor-and-consistency.md)
- [ADR-0010 — Skills library, real terminal and credential store](decisions/ADR-0010-skills-library-terminal-and-credentials.md)
- [ADR-0011 — AI gateway, adaptive questionnaire and scope transparency](decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md)
- [ADR-0012 — Analytical history, run comparison and retention](decisions/ADR-0012-analytical-history-comparison-and-retention.md)
- [ADR-0013 — Passive capture of Claude Code and Codex](decisions/ADR-0013-passive-claude-code-and-codex-capture.md)
- [ADR-0014 — Transcripts as the primary source and real-time capture](decisions/ADR-0014-transcripts-as-primary-source-and-real-time-capture.md)
- [ADR-0015 — Token usage per agent and loop detection](decisions/ADR-0015-token-usage-and-loop-detection.md)

### Maintenance
Update the topic document together with any behavior or contract change. Record structural decisions in ADRs. Keep deferrals in `product/pending.md`. Do not document as implemented something that is only specified.

# Architecture — Overview

## Style
Local modular monolith. UI, core, adapters and local services belong to a single app. No microservices or hosted backend.

## Context
```mermaid
flowchart LR
 H[Harness] -->|structured log| A[Adapter]
 FS[File system] --> W[File watcher]
 A --> N[Normalizer]
 W --> N
 N --> C[Event core]
 C --> P[(Local persistence)]
 P --> UI[React UI]
 UI --> G[Graph and inspection]
 UI --> M[Markdown memory]
 UI --> S[Skills]
 S --> T[Local terminal]
 UI -. selected content .-> AI[Optional external API]
```

## Modules
- **Projects:** registration, discovery and per-project configuration.
- **Integration Manager:** authorized installation/configuration of the adapters and diagnostics.
- **Ingestion:** incremental reading of local sources.
- **Adapters:** translation of specific formats into canonical events.
- **Event Core:** validation, correlation, deduplication and routing.
- **File Observer:** file system changes, independent of the harness.
- **Session Graph:** projection of events into nodes/edges.
- **History/Analytics:** queries, metrics and comparison.
- **Context Manager:** Markdown structure, onboarding and checks.
- **Skills Manager:** library, scopes, editor and terminal.
- **AI Gateway:** optional external providers.
- **Persistence:** local indexes and events.

## Flow
1. The harness writes structured events.
2. The adapter reads and validates the source.
3. The normalizer converts known fields and keeps provenance.
4. The core associates project/session/agent/tool.
5. Persistence writes before the visual update.
6. The UI updates the graph and panels.
7. The file watcher produces independent events; correlation happens only when evidence supports it.

## Architectural rules
- Adapters do not import the UI.
- The UI does not read logs directly.
- Local services restrict access to the paths they need.
- Events have a stable ID or a deduplication key.
- Native, derived and inferred data are told apart.
- An adapter failure cannot corrupt the history.
- Capture with the window closed depends on a reliable local mechanism.

## Suggested structure
```text
src/
  main/
  preload/
  app/
  modules/{projects,monitoring,graph,history,files,context,skills,settings}/
  core/{domain,events,ports,use-cases}/
  adapters/{harness/{antigravity,claude-code,codex},ai}/
  infrastructure/{filesystem,persistence,process,credentials}/
  shared/{components,ipc,types,utils}/
docs/
```
The desktop runtime (Electron + `electron-vite`) and the local database (SQLite through `node:sqlite`) are defined in [ADR-0004](../decisions/ADR-0004-desktop-runtime-and-ipc.md) and [ADR-0005](../decisions/ADR-0005-local-sqlite-persistence.md).

# Testing Strategy

## Priority
Integrity of the capture and the event model before visual fidelity.

## Unit
Parsers, canonical schema, deduplication, ordering, correlation, graph projection, fidelity classification, filters, context/skills operations and cross-platform paths.

## Integration
Incremental reading, cursor resume, persistence, file watcher, project/session association, editor preserving Markdown, credential store, running commands in the terminal and **volume tests** of the analytical history (thousands of events/sessions in real SQLite, search with `LIKE` escaping, explicit truncation, streaming export and transactional deletion without orphans).

## Adapter contract
Use real anonymized fixtures or officially documented formats. Cover unknown events, missing fields, future versions, truncated logs, duplicates, out-of-order timestamps and sessions observed late. Do not invent support.

## UI
Empty/active/completed states; graph with many nodes; messages both ways; side panel; history; visualization selector; visual/Raw editor; keyboard/focus; reduced motion.

## Cross-platform
Build and tests on Windows/Linux. Validate paths, permissions, watchers and credentials.

## Acceptance
An integration is only functional after it captures a real run and faithfully represents the relationships the harness provides.

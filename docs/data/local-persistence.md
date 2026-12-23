# Local Persistence

## Principles
No backend of our own; history and indexes stay on the computer; retention is indefinite by default. Context and skills are Markdown files. The user chooses to keep memory inside the project or in a central folder.

## Categories
| Data | Storage |
|---|---|
| Projects/preferences | Local index |
| Sessions/events | Local SQLite (`node:sqlite` — [ADR-0005](../decisions/ADR-0005-local-sqlite-persistence.md)) |
| Token usage | Local SQLite, `usage_records` table: one row per model response ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)) |
| Prices per model and loop thresholds | Local preferences |
| Messages | Local, according to verbosity and filters |
| File changes | Metadata/hashes; avoid indiscriminate copies |
| Context | Markdown |
| Skills | Markdown |
| API keys | OS credential store |

SQLite through `node:sqlite` was chosen as the database technology after a technical proof ([ADR-0005](../decisions/ADR-0005-local-sqlite-persistence.md)).

## Retention and recovery
History is indefinite by default. Expose its size, export and explicit deletion; do not remove anything automatically. Transactional writes, cursor updated after persistence, deduplication, versioned migrations and recovery after an interruption.

## Diffs
Record path, operation, time and hashes when available. A diff requires reliable previous and current versions. If the previous version does not exist, report it as unavailable; do not reconstruct content that does not exist.

## Backup
Allow local export/backup. Remote sync is out of scope.

> The technical policy for indefinite retention, the analytical scan limit (`25,000` events with `isTruncated`), size inspection (`sqlite`/`-wal`/`-shm`), safe export (`.md` and streaming `.json`) and explicit transactional deletion of sessions is recorded in [ADR-0012](../decisions/ADR-0012-analytical-history-comparison-and-retention.md).

Deleting a session or a project also deletes its usage. Merging two projects preserves it. The `.json` export contains the events, without usage. The comparison report contains the totals.

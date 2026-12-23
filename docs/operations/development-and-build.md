# Development and Build

Electron with `electron-vite`, React, TypeScript, SQLite through the `node:sqlite` module, Biome and Vitest ([ADR-0004](../decisions/ADR-0004-desktop-runtime-and-ipc.md), [ADR-0005](../decisions/ADR-0005-local-sqlite-persistence.md)).

## Requirements
- Node.js 22.15 or later.
- Git on the `PATH`, used by the diffs and by some of the tests.
- No C++ or Rust compiler.

## Scripts
| Command | What it does |
|---|---|
| `npm run dev` | Opens the app with automatic reload |
| `npm run lint` | Checks lint and formatting |
| `npm run format` | Formats the code |
| `npm run typecheck` | Checks the types of both TypeScript projects |
| `npm run test` | Runs the Vitest suite |
| `npm run build` | Compiles to `out/` |
| `npm run preview` | Opens the compiled version |
| `npm run dist` | Generates the installer, ZIP and portable build for Windows x64 in `release/` |
| `npm run dist:installer`, `npm run dist:zip`, `npm run dist:portable` | Generates only one of the formats |

## Local data
The database, central memory, global skills and vault live in `<userData>/data`. On Windows, `%APPDATA%/agent-control/data`.

| Variable | Effect |
|---|---|
| `AGENT_CONTROL_DATA_DIR` | Uses another data folder. It does not isolate `userData` or the single-instance lock |
| `AGENT_CONTROL_SMOKE_TEST=1` | Opens, checks the database and IPC, and exits. Ignored in the packaged app |

The smoke test runs on the compiled version and uses the active data folder. Set a temporary folder as well:

```powershell
$env:AGENT_CONTROL_SMOKE_TEST = '1'
$env:AGENT_CONTROL_DATA_DIR = "$env:TEMP/agent-control-smoke"
npm run build
npx electron .
```

The expected output starts with `AGENT_CONTROL_SMOKE_OK`.

## Distribution
The executables are not signed, and Windows may show a SmartScreen warning. `scripts/package-windows.cjs` repeats the packaging when Windows blocks the executable with `EBUSY`. The extracted ZIP and the installer open much faster than the portable build, which extracts itself every time it opens ([measurements](../testing/startup-audit.md), in Portuguese).

There is no Linux target in `electron-builder.yml`. The code accounts for the platform, but the packaged app has not been validated on it.

## Database and migrations
Each migration in `src/infrastructure/persistence/migrations/` has a checksum and cannot be edited after it is published. An old version of the app does not open a database already migrated by a newer one.

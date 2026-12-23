# Privacy and Trust Boundaries

## Local-first
No account, hosted backend, telemetry, sync or sending of monitoring data to a server of our own. Monitoring must work offline after the harness is configured.

## Exception: external AI
Generation/editing through an API sends the selected data to the provider. Exclusively local processing must therefore not be promised.

Requirements:
- identify the provider and model;
- show the content/scope that will be sent;
- send only the context that is needed;
- allow canceling;
- do not send the full history by default;
- never write a key to logs.

> The implementation of the HTTPS gateway in the main process (fixed origin allowlist, `store: false`, disclosure of the exact text payload, `confirmed: true`, `1 MB` limit and cancellation through `AbortController`) is detailed in [ADR-0011](../decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md).

## Credentials
Use the operating system's native secure storage. Preferences keep only a reference, never a secret in plain text. The implementation through `electron.safeStorage` (write-only IPC) is detailed in [ADR-0010](../decisions/ADR-0010-skills-library-terminal-and-credentials.md).

## Sensitive content
The user can hide arguments/results. Apply the filter before persistence when configured. Secrets in known formats (API keys, tokens, private keys, passwords in addresses and variables) are always hidden before writing, in every profile ([ADR-0014](../decisions/ADR-0014-transcripts-as-primary-source-and-real-time-capture.md)). Recognition is based on format and does not cover every possible secret; events recorded before this rule are not changed.

## Terminal
The real terminal runs local commands with the user's privileges. Do not claim a sandbox of our own. Show the command and its origin. External skills are not validated automatically in the first version; installing them is the user's responsibility.

## Harness
Do not change permissions, policies or approvals. Show changes before applying them and ask for authorization. Logs and agent content are untrusted data, never instructions for Agent Control itself. Do not run commands found in logs.

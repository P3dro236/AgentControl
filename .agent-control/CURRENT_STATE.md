# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-18  
**Fase atual do roadmap:** **Fase 0 — Fundação concluída** (pronto para iniciar a **Fase 1 — Core de eventos**).

> **Separação rigorosa:** a fundação desktop (runtime Electron, IPC isolado, persistência SQLite com migrações versionadas e shell visual de monitoramento) está implementada e validada. Funcionalidades de captura real, file watcher, fluxograma, memória automatizada, skills e IA pertencem às Fases 1–8 e **ainda não estão implementadas**.

## Inspeção Real do Repositório

- **Branch atual de trabalho:** `feat/phase-0-foundation` (derivada de `main` @ `2b24d64`; nenhum `push` automático realizado).
- **Stack confirmada e instalada:** Electron `^45.8.2`, `electron-vite` `^6.0.0`, Vite `^8.4.4`, React `^19.3.1`, TypeScript `^5.9.3`, Biome `^2.6.11`, Vitest `^5.1.2`, SQLite nativo via `node:sqlite`.
- **Estrutura implementada (`src/`):**
  - `src/main/`: bootstrap do runtime, janela Electron com isolamento (`contextIsolation`, `sandbox`, `nodeIntegration: false`, `webSecurity`, bloqueio de popups e `will-navigate`), CSP dev via `onHeadersReceived`, `requestSingleInstanceLock()` e handlers IPC com validação estrita de origem `file://` e frame principal (`senderFrame.parent === null`).
  - `src/preload/`: ponte mínima CommonJS (`out/preload/index.cjs`) expondo apenas `window.agentControl.getSystemStatus()`.
  - `src/app/`: entrada React (`index.html`, `main.tsx`, `App.tsx`) e estilos base da paleta mineral (`tokens.css`, `app.css`) com CSP de produção injetada via plugin Vite `html-csp-production` (`<meta http-equiv="Content-Security-Policy">`).
  - `src/modules/`: `monitoring/MonitoringStage.tsx`, `projects/ProjectsRail.tsx`, `settings/RightDrawer.tsx` e descritores honestos (`planned`) para `history`, `skills`, `context`, `graph`, `files`.
  - `src/core/`: domínio (`modules.ts`, `project.ts`, `system-status.ts`), portas (`persistence-port.ts`, `adapter-port.ts`) e caso de uso `GetSystemHealthUseCase` isolados de runtime e IPC.
  - `src/infrastructure/persistence/`: `SqliteDatabase` (`node:sqlite`, `WAL`, `foreign_keys = ON`, `BEGIN IMMEDIATE`), `MigrationRunner` transacional com checksum SHA-256 normalizado (`CRLF` → `LF`), `0001_initial_foundation` (`projects`, `app_preferences`) e `SqliteProjectRepository` parametrizado.
  - `src/infrastructure/{filesystem,process,credentials}/` e `src/adapters/`: descritores tipados com capacidades marcadas como `unavailable` até suas fases.
  - `src/shared/`: `ipc/{channels,contracts}.ts`, `components/Icons.tsx` (SVGs monocromáticos `1.5px`) e `types/window.d.ts`.
- **Scripts reais disponíveis (`package.json`):** `dev`, `build`, `preview`, `typecheck`, `lint`, `format`, `test`.
- **Testes automatizados (`tests/`):** 7 arquivos, **27 testes** passando (persistência/migrações, saúde do sistema, fronteiras arquiteturais, segurança IPC, segurança `BrowserWindow`, preload e UI shell React).
- **Smoke test Electron:** `AGENT_CONTROL_SMOKE_OK schemaVersion=1`, `SMOKE_DB_CREATED=True`, exit code `0` (validado em Windows; Linux pendente de validação em CI/ambiente alvo).

## O que Já Está Concluído

- Especificação inicial e ADRs 0001–0005 (`ADR-0004` runtime desktop/IPC e `ADR-0005` SQLite `node:sqlite`).
- Memória operacional em `.agent-control/` (11 arquivos).
- **Fase 0 — Fundação** completa e aprovada em Code Review independente (`APROVADO`: `0` crítico, `0` alto, `0` médio, `1` baixo não bloqueante).

## O que Ainda NÃO Foi Implementado

- **Fase 1 — Core de eventos** *(próxima)*: contrato canônico runtime, ingestão incremental, deduplicação, registro de projetos/sessões e file watcher.
- **Fase 2 — Antigravity**, **Fase 3 — Fluxograma**, **Fase 4 — Memória**, **Fase 5 — Skills**, **Fase 6 — IA**, **Fase 7 — Histórico e métricas**, **Fase 8 — Expansão**.

## Pendências e Lacunas Documentais Abertas

Mantidas da auditoria inicial para resolução nas fases correspondentes (ver [TODO.md](TODO.md)):
1. Origem das versões anterior/atual para diffs sem cópias indiscriminadas de arquivos.
2. Modelo exato de captura com UI fechada (bandeja/background vs. retomada incremental por cursor).
3. Alocação do `Credential store` entre Fase 5 (Skills) e Fase 6 (IA).
4. Alinhamento do template `.agent-control/` (9 arquivos em `docs/arquitetura/contexto-operacional.md` vs. 11 adotados aqui).
5. Definição e adição do arquivo `LICENSE` open source.
6. Validação do build/smoke test do Electron em **Linux** (até o momento validado em Windows).
7. Achado `BAIXO` não bloqueante do Code Review: comparar também `parsed.hostname` (case-insensitive) em `isTrustedSenderUrl` para URLs `file://`.

## Próxima Tarefa Recomendada

Iniciar a **Fase 1 — Core de eventos** ([docs/produto/roadmap.md](../docs/produto/roadmap.md)):
1. Integrar a branch `feat/phase-0-foundation` em `main` (quando o mantenedor aprovar) e abrir branch `feat/phase-1-event-core`.
2. Implementar contrato canônico `CanonicalEvent` com validação runtime, migração `0002` (`sessions`, `events`, cursores), ingestão incremental/deduplicação determinística e file watcher multiplataforma.

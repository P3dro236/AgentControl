# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-18  
**Fase atual do roadmap:** **Fase 1 — Core de eventos concluída** (pronto para iniciar a **Fase 2 — Antigravity**).

> **Separação rigorosa:** a fundação desktop (Fase 0) e o núcleo de eventos/ingestão/file watcher/registro de projetos e sessões (Fase 1) estão implementados e validados. Integração real com o Antigravity, fluxograma visual, gerenciador de memória automatizado, skills e IA pertencem às Fases 2–8 e **ainda não estão implementados**.

## Inspeção Real do Repositório

- **Branch `main`:** integrada via fast-forward com a Fase 0 (`3515e78`, local, sem `push`).
- **Branch atual de trabalho:** `feat/phase-1-event-core` (commits incrementais da Fase 1, local, sem `push`).
- **Dependências:** nenhuma nova dependência adicionada na Fase 1 (TypeScript puro em `src/core` + Node 24 builtins `node:sqlite`, `node:fs`, `node:crypto`, `node:path`).
- **Implementado na Fase 1 (`src/`):**
  - `src/core/events/`: contrato canônico `CanonicalEvent` (`schemaVersion: 1`, `AgentMessage`, `ToolInvocation`, `FileChange`, `CANONICAL_EVENT_TYPES`), validador runtime com normalização UTC e rejeição de rollover de calendário, filtro de privacidade (`applyPrivacyFilter`) e deduplicação determinística com tuplas `JSON.stringify` (calculada antes da redação).
  - `src/core/domain/`: `session.ts` (`SessionRecord` com `observedLate`), `event-query.ts` (`PersistedEvent`, `EventQueryFilter`), `modules.ts` (`projects`, `ingestion`, `event-core`, `file-observer` marcados como ativos).
  - `src/core/use-cases/`: `IngestEventsUseCase` (transação única, isolamento cross-project de `sessionId`, limpeza de sessão fantasma em duplicata, reconciliação de `session.started` fora de ordem), `RegisterProjectUseCase`, `ListProjectsUseCase`, `QueryEventsUseCase` (clamp `1..500` com guarda `NaN`), `ListSessionsUseCase`.
  - `src/infrastructure/persistence/`: migração `0002_event_core` (`sessions`, `events`, `ingestion_cursors`), repositórios SQLite parametrizados (`sqlite-session-repository`, `sqlite-event-repository` com `ORDER BY rowid_seq ASC` em paginação `afterRowSeq`, `sqlite-cursor-repository`).
  - `src/infrastructure/filesystem/`: `hash.ts` (SHA-256 em chunks), `IncrementalJsonlIngestor` (descritor `fd` único anti-TOCTOU, detecção de truncamento/rotação inclusive `< 512` bytes, linha final incompleta, `PROJECT_ID_MISMATCH`, diagnósticos atômicos na mesma transação do cursor) e `LocalFileObserver` (`fs.watch` recursivo com fallback por subdiretório, `lstatSync` ignorando symlinks, `isAbsolute(rel)`, baseline silencioso, tratamento de criação/remoção de diretórios e rename inferido `inferred`).
  - `src/main/` & `src/preload/`: `WatcherCoordinator`, validação de hostname `file://` (fechando achado `BAIXO` da Fase 0), `realpathSync.native` + bloqueio da raiz do SO em `projects:register`, 6 canais IPC seguros (`system:get-status`, `projects:list`, `projects:register`, `projects:pick-directory`, `sessions:list`, `events:query`).
  - `src/app/` & `src/modules/`: `ProjectsRail` (registro via dialog nativo ou caminho manual, seleção, sessões com badge `Observada tardiamente`), `MonitoringStage` (painel de eventos persistidos reais com botão `Atualizar` e `Schema v2`), guarda contra race condition (`detailsRequestIdRef`) e `try/catch` em `App.tsx`.
- **Testes automatizados (`tests/`):** 11 arquivos, **42 testes** passando.
- **Smoke test Electron:** `AGENT_CONTROL_SMOKE_OK schemaVersion=2`, `SMOKE_DB_CREATED=True`, exit code `0` (Windows).

## Pendências e Itens Registrados para Próximas Fases

1. **Validação em Linux** (build, `file://`, watchers e smoke test em CI/ambiente alvo).
2. **Arquivo `LICENSE`** na raiz após confirmação da licença pelo mantenedor.
3. **Melhorias `BAIXO` não bloqueantes do Code Review da Fase 1:** extrair helper `registerAuthorizedHandler` em `src/main/ipc-handlers.ts`; unificar convenção de `index` em `IncrementalIngestResult.rejected` para `batchResult.rejected`; ampliar testes de `file-observer` (symlinks/diretórios), `watcher-coordinator`, `ipc-handlers` (novos canais) e `app-shell` (troca rápida de projeto).

## Próxima Tarefa Recomendada

1. Integrar `feat/phase-1-event-core` em `main` (quando aprovado pelo mantenedor).
2. Iniciar a **Fase 2 — Antigravity** (`feat/phase-2-antigravity`): investigar o mecanismo real de logs/configuração do Antigravity, configuração assistida com autorização explícita, perfis de detalhe (`Essencial`, `Detalhado`, `Diagnóstico`), fixtures reais anonimizadas e teste E2E.

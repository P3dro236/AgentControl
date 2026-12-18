# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-18  
**Fase atual do roadmap:** **Fase 2 — Antigravity concluída** (pronto para iniciar a **Fase 3 — Fluxograma**).

> **Separação rigorosa:** a fundação desktop (Fase 0), o núcleo de eventos/ingestão/file watcher/registro de projetos e sessões (Fase 1) e a integração real com o **Antigravity** (Fase 2) estão implementados e validados. Fluxograma visual, gerenciador de memória automatizado, skills, IA, histórico analítico e adaptadores Claude Code/Codex pertencem às Fases 3–8 e **ainda não estão implementados**.

## Inspeção Real do Repositório

- **Branch `main`:** integrada via fast-forward com a Fase 1 (`3f52f34`, local, sem `push`).
- **Branch atual de trabalho:** `feat/phase-2-antigravity` (commits incrementais da Fase 2, local, sem `push`).
- **Dependências:** nenhuma nova dependência adicionada na Fase 2 (TypeScript puro em `src/core` + Node 24 builtins `node:sqlite`, `node:fs`, `node:crypto`, `node:path`).
- **Implementado na Fase 1 (`src/`):**
  - `src/core/events/`: contrato canônico `CanonicalEvent` (`schemaVersion: 1`, `AgentMessage`, `ToolInvocation`, `FileChange`, `CANONICAL_EVENT_TYPES`), validador runtime com normalização UTC e rejeição de rollover de calendário, filtro de privacidade (`applyPrivacyFilter`) e deduplicação determinística com tuplas `JSON.stringify` (calculada antes da redação).
  - `src/core/domain/`: `session.ts` (`SessionRecord` com `observedLate`), `event-query.ts` (`PersistedEvent`, `EventQueryFilter`), `modules.ts` (`projects`, `ingestion`, `event-core`, `file-observer` marcados como ativos).
  - `src/core/use-cases/`: `IngestEventsUseCase` (transação única, isolamento cross-project de `sessionId`, limpeza de sessão fantasma em duplicata, reconciliação de `session.started` fora de ordem), `RegisterProjectUseCase`, `ListProjectsUseCase`, `QueryEventsUseCase` (clamp `1..500` com guarda `NaN`), `ListSessionsUseCase`.
  - `src/infrastructure/persistence/`: migração `0002_event_core` (`sessions`, `events`, `ingestion_cursors`), repositórios SQLite parametrizados (`sqlite-session-repository`, `sqlite-event-repository` com `ORDER BY rowid_seq ASC` em paginação `afterRowSeq`, `sqlite-cursor-repository`).
  - `src/infrastructure/filesystem/`: `hash.ts` (SHA-256 em chunks), `IncrementalJsonlIngestor` (descritor `fd` único anti-TOCTOU, detecção de truncamento/rotação inclusive `< 512` bytes, linha final incompleta, `PROJECT_ID_MISMATCH`, diagnósticos atômicos na mesma transação do cursor) e `LocalFileObserver` (`fs.watch` recursivo com fallback por subdiretório, `lstatSync` ignorando symlinks, `isAbsolute(rel)`, baseline silencioso, tratamento de criação/remoção de diretórios e rename inferido `inferred`).
- **Implementado na Fase 2 (`src/`):**
  - `src/core/domain/integration.ts` & `src/core/ports/adapter-port.ts`: `INTEGRATION_HARNESS_IDS`, `DETAIL_PROFILES` (`essential`, `detailed`, `diagnostic`), `DETAIL_PROFILE_SPECS` (com aviso explícito de tokens no modo `diagnostic`), `AdapterCapabilities`, `ConfigurationPreview` (`create` | `update` | `delete`), `ProjectIntegrationRecord`, `AdapterSyncSummary`, `HarnessAdapterPort`, `IntegrationRepositoryPort`. `modules.ts` atualizado com `integration-manager` e `adapters` como ativos.
  - `src/infrastructure/persistence/`: migração `0003_project_integrations` e `SqliteIntegrationRepository` (re-exportado no barrel).
  - `src/adapters/harness/antigravity/`: adaptador híbrido `AntigravityAdapter` (`ADR-0006`): `hooks-configurator.ts` (`.agents/hooks.json` preservando backup original `.bak`, proteção contra symlinks inclusive quebrados e diretórios intermediários, rejeição de metacaracteres de shell incluindo `%`, `!`, `^`, `\0`, preview de remoção da regra diagnóstica), `collector-template.ts` (coletor Node fail-open gravando em `<dataDir>/streams/<projectId>/antigravity-hooks.jsonl`, sanitização YAML via `JSON.stringify`), `hook-parser.ts`, `transcript-parser.ts` (descarta `input_tokens`, `cache_read_tokens` e `output_tokens`; `skipToolLifecycleEvents` evita duplicação `tool.*` no modo híbrido), `parser-utils.ts` (helpers compartilhados), `session-discovery.ts` (`isTrustedTranscriptPath`, `isSafeExistingTranscriptPath` com verificação de `realpathSync` contido em `brain`, `textReferencesProjectRoot` cross-platform), reconstrução streaming de `pendingTools` pós-restart (`reconstructPendingTools`), teto `MAX_BATCH_BYTES = 4 MB` e diagnósticos para eventos rejeitados (`#recordRejectedDiagnostics`).
  - `src/main/` & `src/preload/`: `registerAuthorizedHandler` em `ipc-handlers.ts` (fechando achado `BAIXO` da Fase 1), 11 canais IPC seguros (incluindo os 5 de `integrations:antigravity:{status,preview,configure,sync,uninstall}` com exigência estrita de `authorized === true`).
  - `src/modules/monitoring/AntigravityPanel.tsx`: detecção, capacidades declaradas, seletor de 3 perfis com aviso explícito de tokens em `Diagnóstico`, regra opcional, autorização em duas etapas (preview + prompt copiável + checkbox obrigatório), sincronização manual, confirmação inline de remoção e `runAction` sem race condition ao trocar de projeto.
- **Fixtures & Testes (`tests/`):** 3 fixtures reais anonimizadas em `tests/fixtures/antigravity/` (sem caminhos pessoais); 12 arquivos, **54 testes** passando.
- **Smoke test Electron:** `AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0` (Windows).
- **Code Review independente (Fase 2):** Rodada 1 apontou 3 `ALTO`, 6 `MÉDIO` e 4 `BAIXO` (todos corrigidos em `2db5454`); Rodada 2 emitiu veredito **`APROVADO`** (`0` crítico, `0` alto, `0` médio, `1` baixo não bloqueante).

## Pendências e Itens Registrados para Próximas Fases

1. **Validação em Linux** (build, `file://`, watchers, symlinks e smoke test em CI/ambiente alvo).
2. **Arquivo `LICENSE`** na raiz após confirmação da licença pelo mantenedor.
3. **Melhorias `BAIXO` não bloqueantes registradas:**
   - Fase 1: unificar convenção de `index` em `IncrementalIngestResult.rejected` para `batchResult.rejected`; ampliar testes de `file-observer` (symlinks/diretórios) e `watcher-coordinator`.
   - Fase 2: usar `StringDecoder('utf8')` em `reconstructPendingTools` (`antigravity-adapter.ts`) para caracteres multi-byte na fronteira de 64 KB; aplicar `trimNonEmpty` em `toolCall.name`/`id` no `hook-parser.ts`; ampliar testes explícitos dos perfis `detailed`/`diagnostic` no parser e `ON DELETE CASCADE` em `project_integrations`.

## Próxima Tarefa Recomendada

1. Integrar `feat/phase-2-antigravity` em `main` via fast-forward (quando aprovado pelo mantenedor).
2. Iniciar a **Fase 3 — Fluxograma** (`feat/phase-3-flowchart`): prova técnica de biblioteca de grafo/layouts, projeção do `Session Graph` (agentes/subagentes, mensagens direcionais, ferramentas), persistência visual pós-conclusão, painel lateral de inspeção e árvore de arquivos/diffs.

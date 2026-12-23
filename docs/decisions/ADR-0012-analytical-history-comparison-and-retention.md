# ADR-0012 — Histórico Analítico, Comparação de Execuções e Política de Retenção (Fase 7)

- Status: Aceito, alterado por [ADR-0015](ADR-0015-token-usage-and-loop-detection.md)
- Decisão: Implementar o módulo **History / Analytics** 100% localmente sobre o schema SQLite `v3` existente (zero migrações adicionais e zero novas dependências npm), utilizando projeção escalar nativa (`json_type` + `SUBSTR(json_extract(...), 1, N)`) para evitar `JSON.parse` de payloads volumosos em memória, com teto explícito `MAX_ANALYTICS_EVENTS = 25_000` e sinalização honesta `isTruncated`. Manter retenção indefinida por padrão, expondo tamanho em disco (`sqlite` + `-wal` + `-shm`), exportação local segura via `dialog.showSaveDialog` no processo principal (`O_NOFOLLOW`, bloqueio de `.git`, streaming paginado em JSON) e exclusão transacional explícita de sessão com `confirmed === true`.

## Contexto
A Fase 7 exige métricas de duração, falhas e ferramentas, comparação de execuções, relatórios e planos de melhoria, além de pesquisa, filtros e testes de volume ([roadmap.md](../product/roadmap.md)). Em paralelo, [local-persistence.md](../data/local-persistence.md) exige retenção indefinida por padrão com transparência de tamanho, exportação/backup local e exclusão explícita sem remoção automática.

Pelas regras de privacidade e escopo ([event-model.md](../architecture/event-model.md), [pending.md](../product/pending.md)), o Agent Control **não** coleta nem estima tokens/custos, **não** inclui métricas de desempenho de skills (adiado) e **não** oferece replay animado de sessões antigas.

## Decisão

### 1. Agregação analítica sobre `schemaVersion = 3` com projeção escalar SQLite
- `SqliteHistoryRepository` (`src/infrastructure/persistence/sqlite-history-repository.ts`) reutiliza as tabelas `sessions` e `events` e os índices existentes de `0002_event_core` (`idx_sessions_project_last_event`, `idx_events_project_occurred`, `idx_events_session_occurred`, `idx_events_project_type`), preservando `schemaVersion = 3`.
- Em vez de desserializar `data_json` completo (que pode conter saídas grandes de ferramentas), `queryProjectAnalyticsFacts` projeta apenas os campos escalares necessários (`toolName`, `invocationId`, `startedAt`, `completedAt`, `path` e detalhe limitado de falha/diagnóstico) usando `json_type` e `SUBSTR(json_extract(...), 1, N)` diretamente no SQLite.
- Limite explícito de segurança por varredura analítica: `MAX_ANALYTICS_EVENTS = 25_000` (lendo `maxEvents + 1` para detectar truncamento real e expor `isTruncated = true` sem omitir silenciosamente).
- Eventos sem sessão associada (`session_id IS NULL`, como eventos independentes do `LocalFileObserver`) são contabilizados separadamente (`unassignedEventCount`, `unassignedFileChangeCount`) e exibidos de forma transparente.

### 2. Duração honesta e correlação de ferramentas
- Cada sessão classifica explicitamente a origem da sua duração (`durationKind`):
  - `native`: `startedAt` e `endedAt` válidos com `endedAt >= startedAt` em sessão encerrada (`status !== 'running'`).
  - `elapsed_active`: sessão em andamento (`status === 'running'`), medida até `lastEventAt`.
  - `observed_span`: fallback quando faltam timestamps nativos (`startedAt`/`endedAt`), medida entre o início observado e `lastEventAt`.
- Invocações de ferramentas são correlacionadas dentro da sessão por `correlationId ?? invocationId ?? event.id` (mesma precedência de [ADR-0007](ADR-0007-graph-engine-and-layouts.md)). Quando `tool.completed` ou `tool.failed` chega sem `startedAt`, a latência **não** é fabricada como `0 ms` (`measuredCount` contabiliza apenas pares com `completedAt >= startedAt`).

### 3. Comparação determinística e relatórios offline baseados em evidências
- `compareSessionExecutions` compara `Sessão A (base)` vs. `Sessão B (comparada)` de forma determinística: deltas numéricos assinados, comparação por ferramenta, interseção/diferença de arquivos tocados (`shared`, `onlyBase`, `onlyCandidate`) e ressalvas explícitas (`observedLate`, `running`, `inferred`, `isTruncated`).
- Relatórios analíticos e **planos de melhoria** são gerados em Markdown puramente no domínio (`src/core/domain/history-analytics.ts`), 100% offline e sem exigir LLM, derivando recomendações exclusivamente de evidências observadas (falhas recorrentes de ferramentas, falhas de sessão/agente, diagnósticos de adaptador, sessões `observedLate`, outliers de repetição/latência e regressões entre execuções). Quando não há anomalias, o relatório informa isso explicitamente sem inventar problemas.

### 4. Pesquisa parametrizada e paginação
- `searchEvents` aplica consultas SQL parametrizadas com paginação (`limit` limitado a `1..500`, padrão `100`, `offset >= 0` e `totalMatching`).
- Pesquisas textuais escapam `\`, `%` e `_` literais com `LOWER(...) LIKE ? ESCAPE '\'`, evitando falsos positivos em buscas como `run_command` ou `100%`.
- Intervalos de data (`YYYY-MM-DD`) são normalizados em UTC (`T00:00:00.000Z` a `T23:59:59.999Z`); sessões são filtradas por sobreposição (`lastEventAt >= fromIso` e `firstEventAt <= toIso`) para cobrir execuções que atravessam a meia-noite.

### 5. Retenção indefinida, exportação segura e exclusão explícita
- **Retenção padrão:** indefinida, sem compactação destrutiva ou remoção automática.
- **Armazenamento:** `history:get-storage-info` expõe o tamanho em bytes de `agent-control.sqlite`, `-wal` e `-shm`, além das contagens totais e por projeto.
- **Exportação local segura:** `history:export-report` (`.md` gerado no próprio processo principal, sem aceitar conteúdo arbitrário do renderer) e `history:export-project-json` (`.json` gravado em **streaming paginado** lote a lote diretamente no descritor `fd`) usam `dialog.showSaveDialog` no `main`, `O_NOFOLLOW`, validação de extensão e bloqueio de `.git` pré e pós-`realpathSync.native`.
- **Exclusão explícita:** `history:delete-session` exige `confirmed === true` e executa, dentro de `runInTransaction`, `DELETE FROM events WHERE project_id = ? AND session_id = ?` seguido de `DELETE FROM sessions WHERE id = ? AND project_id = ?` (evitando eventos órfãos causados por `ON DELETE SET NULL` em `0002_event_core`). Os `ingestion_cursors` são preservados para evitar reimportação silenciosa de sessões excluídas intencionalmente.

### 6. Contratos IPC
- Adição de 7 canais invoke: `history:get-overview`, `history:compare-sessions`, `history:search-events`, `history:get-storage-info`, `history:export-report`, `history:export-project-json` e `history:delete-session`.
- Total da ponte IPC: **53 canais invoke + 1 canal push** (`54` métodos no `preload`).

## Consequências
- Zero novas dependências npm e `schemaVersion` mantido em `3`.
- Todos os 12 módulos arquiteturais em `ARCHITECTURE_MODULES` ficam ativos (`active` ou `active-foundation`).
- Futuros testes ou otimizações (ex.: compactação voluntária ou índices `FTS5` caso o volume ultrapasse dezenas de milhares de eventos por projeto) podem ser introduzidos em migrações posteriores sem quebrar os contratos da v1.

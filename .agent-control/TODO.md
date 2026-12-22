# TODO — Agent Control

Lista viva de investigações, pendências, implementações planejadas, problemas encontrados e itens adiados. Referência principal: [docs/produto/roadmap.md](../docs/produto/roadmap.md) e [docs/produto/pending.md](../docs/produto/pending.md).

## 1. Investigações e Provas Técnicas Necessárias

- [x] Escolher **runtime desktop** multiplataforma (Windows e Linux), estratégia de IPC seguro UI/processo local e empacotamento *(Electron + `electron-vite` — ADR-0004)*.
- [x] Escolher **bundler**, linter, formatador e framework de testes para o projeto React + TypeScript *(Vite, Biome, Vitest)*.
- [x] Escolher **banco de dados local** para eventos, sessões e índices *(SQLite via `node:sqlite` — ADR-0005)*.
- [x] Avaliar **biblioteca de grafo** e algoritmos de layout para múltiplos modos selecionáveis *(ADR-0007: SVG/React sem dependências + `hierarchy`, `radial`)*.
- [x] Investigar o **formato e mecanismo real de log/configuração do Antigravity** *(ADR-0006: Lifecycle Hooks + `transcript.jsonl`)*.
- [x] Definir estratégia para **detecção de sessões em andamento** e sinalização de observação tardia *(descoberta passiva em `brain/` + `observedLate`)*.
- [ ] Definir estratégia de **correlação de delegação** quando faltarem IDs nativos.
- [x] Definir **política técnica de compactação/limite** de histórico preservando retenção indefinida por padrão *(ADR-0012: retenção indefinida por padrão, tamanho SQLite, exportação local atômica `.md`/`.json`, exclusão explícita `confirmed === true` e varredura analítica limitada aos 25.000 eventos mais recentes)*.
- [x] Definir **estratégia de diff** *(ADR-0008: Git `HEAD` via `execFileSync`, `256 KB`, binário, removido, indisponibilidade explícita sem cópias indiscriminadas)*.
- [x] Definir como será obtida a **lista e atualização de modelos padrão** por provedor de IA *(ADR-0011: catálogo base curado + ID manual + `ai:list-models` confirmado sob demanda com cache em `app_preferences`)*.
- [x] Definir **caminhos padrão** para pasta central de memória e skills globais em Windows e Linux *(ADR-0009: `<dataDir>/memory/`; ADR-0010: `<dataDir>/skills/global/` e `<project.rootPath>/.agents/skills/`)*.

## 2. Pendências Técnicas e de Repositório

- [x] Commitar `.agent-control/` em commit dedicado (`docs: add operational memory structure`) em `main` (`2b24d64`).
- [x] Criar `.gitignore` adequado ao ecossistema Node/TypeScript e Electron (`c4f17a7`).
- [ ] Definir e adicionar arquivo `LICENSE` na raiz após confirmação da licença pelo mantenedor.
- [ ] Validar build e smoke test do Electron em **Linux** (além do Windows já validado).
- [x] Comparar `parsed.hostname` (case-insensitive) em `isTrustedSenderUrl` para URLs `file://` *(concluído na Fase 1)*.
- [x] Extrair helper `registerAuthorizedHandler` em `src/main/ipc-handlers.ts` *(concluído na Fase 2 — `129aa28`)*.
- [ ] Unificar `index` em `IncrementalIngestResult.rejected` para `batchResult.rejected` *(achado `BAIXO` da Fase 1)*.
- [ ] Usar `StringDecoder('utf8')` em `reconstructPendingTools` (`src/adapters/harness/antigravity/antigravity-adapter.ts`) para caracteres multi-byte na fronteira de 64 KB *(achado `BAIXO` do Code Review da Fase 2)*.
- [ ] Aplicar `trimNonEmpty` em `toolCall.name`/`id` em `hook-parser.ts` e ampliar testes explícitos dos perfis `detailed`/`diagnostic` no parser e `ON DELETE CASCADE` em `project_integrations` *(sugestões não bloqueantes da Fase 2)*.
- [ ] Ampliar testes unitários de `LocalFileObserver` (symlinks/diretórios) e `WatcherCoordinator`.
- [ ] Fatiar subfunções em `projectSessionGraph` e `inspectProjectFileDiff`; avaliar migração futura de `execFileSync`/`readFileSync` para APIs assíncronas *(sugestões não bloqueantes do Code Review da Fase 3)*.
- [ ] Ampliar testes de `project-files-inspector` (symlinks, repo Git sem `HEAD`), paginação `> 5.000` eventos em `GetSessionGraphUseCase` e teste explícito de `senderFrame: null` nos 5 canais IPC da Fase 3.
- [x] Desabilitar `Abrir no editor` na view de consistência também para arquivos `too_large` (`> 512 KB`) e checar `contextVersionRef` nos callbacks de `copyToClipboard` em `src/modules/context/MemoryWorkspacePanel.tsx` *(corrigido na Fase 5 — `9c0dc92`)*.
- [ ] Ampliar testes de symlink de diretório (`design/` e `.agent-control/`) e troca de projeto/escopo durante `save`/`reload` em voo na UI *(riscos residuais menores da Fase 4)*.
- [x] Evitar sobrescrever `#killTimer` em chamadas repetidas de `cancel()` em `src/infrastructure/process/skills-terminal-runner.ts` e ignorar resposta tardia de `getSkillsTerminalState` quando `prev.sessionId !== null` e diferente em `src/modules/skills/SkillsTerminalPanel.tsx` *(corrigido na Fase 6 — `0148f91` e `d1696d9`)*.
- [ ] Modularizar futuramente `src/main/ipc-handlers.ts` por domínio (ex.: `skills` e `credentials`) e ampliar testes de `EPIPE` em stdin fechado e truncamento do buffer circular (`> 256 KB` / `> 400 chunks`) *(sugestões não bloqueantes da Fase 5)*.
- [ ] Envolver `closeSync(fd)` no bloco de limpeza de `.tmp` em `src/infrastructure/filesystem/safe-export-writer.ts` e aplicar `sanitizeMarkdownInline` em `rec.title`/`rec.evidence`/`rec.action` ao serializar Markdown em `src/core/domain/history-reports.ts` *(2 achados `BAIXO` não bloqueantes da Fase 7 — Rodada 2)*.
- [ ] Decidir o modelo de **captura com UI fechada** (processo em segundo plano/bandeja vs. gravação contínua pelo harness com retomada por cursor).
- [x] Alinhar se o `Credential store` deve ser entregue na Fase 5 (Skills) ou Fase 6 (IA) em [docs/produto/roadmap.md](../docs/produto/roadmap.md) *(entregue na Fase 5 via `electron.safeStorage` write-only — ADR-0010; consumido pelo AI Gateway na Fase 6)*.
- [x] Alinhar o template `.agent-control/` (9 arquivos em [docs/arquitetura/contexto-operacional.md](../docs/arquitetura/contexto-operacional.md) vs. 11 arquivos usados neste repositório) antes da Fase 4 *(ADR-0009: 7 mínimos obrigatórios + 4 complementares/condicionais)*.

## 3. Próximas Implementações (Roadmap)

### Fase 0 — Fundação *(concluída)*
- [x] Registrar ADRs das escolhas de runtime desktop e persistência local (`ADR-0004`, `ADR-0005`).
- [x] Criar scaffold React + TypeScript com estrutura modular inicial (`src/`).
- [x] Configurar comunicação segura (IPC) entre UI e processo local.
- [x] Definir camada inicial de persistência e migrações versionadas (`0001_initial_foundation`).
- [x] Configurar `npm run dev`, `typecheck`, `lint`, `test` e `build`.
- [x] Validar inicialização e build local em Windows *(Linux registrado em Pendências Técnicas)*.

### Fase 1 — Core de eventos *(concluída)*
- [x] Contrato canônico (`CanonicalEvent`), validação runtime, filtro de privacidade e deduplicação determinística.
- [x] Migração SQLite `0002_event_core` (`sessions`, `events`, `ingestion_cursors`), ingestão incremental por cursor e persistência transacional.
- [x] Registro de projetos e rastreamento de sessões (incluindo `observedLate` e eventos fora de ordem).
- [x] File watcher local multiplataforma (`LocalFileObserver`) e painel de consulta de eventos persistidos.

### Fase 2 — Antigravity *(concluída)*
- [x] Investigar e registrar mecanismo real em `ADR-0006` (Lifecycle Hooks `.agents/hooks.json` + leitura incremental de `transcript.jsonl`).
- [x] Contratos de integração (`HarnessAdapterPort`, `DETAIL_PROFILES`), migração `0003_project_integrations` e `SqliteIntegrationRepository`.
- [x] Adaptador híbrido `AntigravityAdapter` com autorização explícita, backup `.bak` preservado, deduplicação híbrida `tool.*`, reconstrução de `pendingTools` pós-restart, proteção contra symlinks e metacaracteres de shell, e descarte de tokens.
- [x] 5 canais IPC seguros (`integrations:antigravity:*`) + painel de integração (hoje `IntegrationPanel`) com autorização em duas etapas e aviso de tokens em `Diagnóstico`.
- [x] Fixtures reais anonimizadas e testes E2E (54/54 testes passando, smoke test Electron `schemaVersion=3`, Code Review `APROVADO`).

### Fase 3 — Fluxograma *(concluída)*
- [x] Registrar `ADR-0007` (motor SVG/React + 3 layouts) e `ADR-0008` (árvore de arquivos e diffs honestos via Git `HEAD`).
- [x] Projeção pura `projectSessionGraph` (agentes/subagentes, ida e volta, ferramentas agrupadas, fases, persistência pós-conclusão sem replay animado, dados incompletos) e diff unificado limitado (`computeUnifiedTextDiff`).
- [x] `GetSessionGraphUseCase` com paginação até `5.000` eventos e `order: 'desc'` para os 200 eventos `file.*` mais recentes por tipo; `SqlitePreferencesRepository` sobre `app_preferences`.
- [x] `project-files-inspector` (árvore sob demanda com `entriesTruncated`/`depthTruncated` e diffs Git `HEAD` com `--show-toplevel`, `blob`, `256 KB`, binário, removido e indisponibilidade explícita) + 5 canais IPC seguros.
- [x] `SessionGraphCanvas` (3 layouts com separação `22px`, canvas escurecido no estado vazio), `GraphInspectorPanel` (expandir/resumir comando, `<details>` para entrada/saída, `Ver diff`), `ProjectFilesPanel` (`harness` vs `filesystem`), sessões selecionáveis e barra de status técnica (`69/69` testes, smoke test `schemaVersion=3`, Code Review `APROVADO` na Rodada 3).

### Fase 4 — Memória *(concluída)*
- [x] Registrar `ADR-0009` (caminhos `<dataDir>/memory/`, template 7+4, editor Visual/Raw seguro e consistência somente leitura).
- [x] Domínio puro (`src/core/domain/context-memory.ts`), `UpdateProjectMemoryLocationUseCase`, parser Markdown seguro (`src/shared/utils/markdown-parser.ts`) com `sanitizeHref` allowlist.
- [x] `MarkdownMemoryStore` (`src/infrastructure/filesystem/markdown-memory-store.ts`) com `initializeStructure` (somente diretórios), `openNoFollow`, `probeSlotStatus` (`StringDecoder('utf8')` 4 KB, `too_large`), `createOnly` (`O_EXCL`), `512 KB`, bloqueio de symlinks/reservados Windows e `validateProjectConsistency`.
- [x] 6 canais IPC seguros (`context:*`, total 22 canais) + preload tipado + `MarkdownRenderer`, `MarkdownEditorPane` (Visual/Raw, menu `⋯`, `Copiar` bruto, `Desfazer`/`Refazer`, `Ctrl+S`) e `MemoryWorkspacePanel` (`contextVersionRef`, `pendingOps`, `tabsByContextRef` LRU 10, preservação de rascunhos em `MonitoringStage`, `84/84` testes, smoke test `schemaVersion=3`, Code Review `APROVADO` na Rodada 2).

### Fase 5 — Skills *(concluída)*
- [x] Registrar `ADR-0010` (caminhos `<dataDir>/skills/global/` e `<project.rootPath>/.agents/skills/`, terminal real via `shell: true` e Credential Store `safeStorage` write-only).
- [x] Domínio puro (`src/core/domain/skills.ts`, `src/core/domain/credentials.ts`), porta `CredentialStorePort` e sanitizador ANSI (`src/shared/utils/ansi.ts`).
- [x] `MarkdownSkillsStore` (CRUD, 10 categorias padrão + personalizadas, descoberta plana `npx skills add`, `O_NOFOLLOW`, `O_EXCL`, exclusão segura com `rmdirSync`, `copy`/`move` recusando `NON_EMPTY_SKILL_DIR`, import/export via diálogos nativos no `main`, bloqueio de `.git` e `512 KB`).
- [x] `SkillsTerminalRunner` (terminal real via `spawn(..., { shell: true })`, `cwd` resolvido no `main`, `child.stdin.on('error')`, `taskkill.exe /T /F` + `SIGKILL` fallback, throttle `40 ms`, buffer `256 KB`) e `SafeStorageCredentialStore` (`O_NOFOLLOW` `1 MB`, `Object.create(null)`, recusando `basic_text`/`unknown`, IPC write-only).
- [x] Editor `MarkdownEditorPane` compartilhado em `src/shared/components/`, `SkillsWorkspacePanel`, `SkillsTerminalPanel`, `CredentialsSection` no `RightDrawer` e aba `Skills` em `MonitoringStage` (`104/104` testes, smoke test `schemaVersion=3`, Code Review `APROVADO` na Rodada 2).

### Fase 6 — IA *(concluída)*
- [x] Registrar `ADR-0011` (gateway HTTPS no processo principal via `fetch` nativo, allowlist fixa, `store: false`, transparência de escopo e questionário adaptativo).
- [x] Domínio puro (`src/core/domain/ai.ts`) e porta `AiGatewayPort` (`ai-gateway` ativo em `modules.ts`, validação de modelos + rejeição de legados Gemini inclusive com prefixo `models/`, `createAiRequestId`, construtores determinísticos e parsers estritos 3–10 perguntas / `512 KB`).
- [x] `HttpAiGateway` (`src/adapters/ai/http-ai-gateway.ts`) com allowlist fixa HTTPS (`google-gemini`, `openai`, `anthropic`), `redirect: 'error'`, leitura limitada a `1 MB`, timeout `60 s`, `AbortController`, proteção anti-TOCTOU (`expectedConfig` → `AI_CONFIG_CHANGED`), `redactSecret`, `listRemoteModels` cacheado em `app_preferences` e `cancelAll()` no `shutdown`.
- [x] 7 canais IPC invoke (`ai:*`, total **46 invoke + 1 push**, `47` métodos no bridge) com `confirmed === true` obrigatório nas 4 chamadas externas e `safeAiLogger`.
- [x] UI da Fase 6 (`AiScopeDisclosureCard`, `AiAssistedEditBar`, `AiSettingsSection`, `AiCreateSkillPanel`, `SparklesIcon`, atalho `Criar skill (IA) · Ativo · F6` no `RightDrawer` e tag `Fase 6`), além dos 2 ajustes `BAIXO` da Fase 5 (`120/120` testes, smoke test `schemaVersion=3`, Code Review `APROVADO` na Rodada 2 com `0` achados).

### Fase 7 — Histórico e métricas *(concluída)*
- [x] Registrar `ADR-0012` (histórico analítico, comparação de execuções, política de retenção indefinida com controles locais e estratégia de volume sobre `node:sqlite`, `schemaVersion = 3`).
- [x] Domínio puro (`src/core/domain/history-analytics.ts`, `src/core/domain/history-reports.ts`), porta `HistoryRepositoryPort` e casos de uso (`src/core/use-cases/history-analytics.ts`): duração (`native`/`elapsed_active`/`observed_span`), falhas, ferramentas (sem tokens/custo nem métricas de skills), truncamento consciente (`25.000` eventos, `eventsOmittedByTruncation`), comparação lado a lado e relatórios Markdown + planos de melhoria.
- [x] `SqliteHistoryRepository`, `event-row-mapper.ts` compartilhado e `safe-export-writer.ts` (escrita atômica `.tmp` + `renameSync` para `.md` e `.json` em streaming), com guarda `json_valid(data_json) = 1`, filtro por data via subconsulta indexada, seleção dos `maxEvents + 1` eventos mais recentes, escape `LIKE`, tamanho em disco SQLite e exclusão transacional sem órfãos (preservando `ingestion_cursors`).
- [x] 7 canais IPC invoke (`history:*`, total **53 invoke + 1 push**, `54` métodos no bridge) com `confirmed === true` em `history:delete-session` e validação `PROJECT_NOT_FOUND` em `history:get-storage-info`.
- [x] Workbench analítico (`HistoryWorkspacePanel`, `HistoryOverviewSection`, `HistoryCompareAndSearchSections`, `history-formatters`, `HistoryIcon`), filtro rápido em `ProjectsRail`, atalho no `RightDrawer`, aba `Histórico` e tag `Fase 7` em `MonitoringStage`, e teste de volume com 12.300 eventos / 60 sessões (`128/128` testes, smoke test `schemaVersion=3`, Code Review `APROVADO` na Rodada 2).

### Fases Seguintes (Visão Macro)
- [ ] **Fase 8 — Expansão *(em andamento)*:**
  - [x] Adaptadores Claude Code e Codex por leitura passiva de transcripts.
  - [x] Permitir trocar a pasta de um projeto movido sem perder o histórico.
  - [ ] Validar os dois adaptadores com sessões do dia a dia e no Windows.
  - [ ] Polimento visual, acessibilidade, movimento reduzido e publicação de releases Windows/Linux.

## 4. Problemas e Lacunas Encontrados

*Nenhum bug de código (o repositório ainda não contém código-fonte).* As 6 tensões/lacunas documentais identificadas na auditoria inicial estão detalhadas em [CURRENT_STATE.md](CURRENT_STATE.md):

1. Diffs de arquivos vs. restrição a metadados/hashes sem cópias indiscriminadas.
2. Ambiguidade sobre captura com UI fechada no monólito desktop.
3. Posicionamento do `Credential store` na Fase 5 vs. dependência explícita da Fase 6 (IA).
4. Fronteira entre aviso de consumo de tokens no harness e não coleta de tokens no `CanonicalEvent`.
5. Diferença entre template de 9 arquivos em `docs/arquitetura/contexto-operacional.md` e 11 arquivos adotados aqui.
6. Ausência de `.gitignore` e `LICENSE` na raiz.

## 5. Itens Explicitamente Adiados / Fora do Escopo da v1

| Item | Estado |
|---|---|
| Métricas de desempenho das skills | Adiado |
| Replay animado de sessões antigas | Fora do escopo |
| Interface mobile | Fora do escopo (v1) |
| Instaladores e releases | Posterior; inicialmente `clone` + `npm` |
| Acabamento visual final | Depois da validação funcional |
| Terminal geral para controlar agentes | Fora do escopo (terminal de skills permanece) |
| Iniciar sessões / enviar tarefas aos harnesses | Fora do escopo |
| Gestão de permissões / aprovações do harness | Fora do escopo |
| Backend remoto, conta, telemetria, sync ou colaboração | Fora do escopo |

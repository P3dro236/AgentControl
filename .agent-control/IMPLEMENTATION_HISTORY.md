# Histórico de Implementações — Agent Control

Registro cronológico das entregas realizadas no projeto. Mantenha novas entradas em ordem cronológica (mais recente no topo ou abaixo, preservando consistência) usando o template padrão abaixo.

## Template Padrão

```markdown
## AAAA-MM-DD — Título curto da entrega
- **Data:** AAAA-MM-DD
- **Alterações realizadas:** resumo objetivo do que foi implementado ou alterado.
- **Arquivos afetados:** lista de caminhos relativos criados/modificados/removidos.
- **Justificativa:** motivo técnico ou de produto (com referência a fase/ADR/issue).
- **Testes / verificações executados:** comandos ou inspeções realizados.
- **Resultado:** aprovado / pendente / falhas encontradas.
- **Commit:** `<hash>` — `<mensagem Conventional Commits>` (ou motivo se sem commit).
```

---

## 2026-12-22 — Fase 8: Consumo da Sessão e Consumo Total
- **Objetivo:** separar o que um pedido gastou do que a conversa já trazia, e mostrar o total por período em um lugar próprio.
- **Alterações realizadas:** tokens novos como número principal, com o cache relido à parte; painel do fluxograma restrito à sessão aberta; aba **Consumo** com período e projeto; consumo de subagentes reutilizados dividido entre os turnos que os usaram; canal `usage:get-overview`.
- **Decisões:** itens 6 a 8 do [ADR-0015](../docs/decisions/ADR-0015-token-usage-and-loop-detection.md).
- **Testes:** `tests/node/session-usage.test.ts`, `tests/node/ipc-handlers.test.ts` e `tests/ui/usage.test.tsx`, além da suíte completa.

## 2026-12-22 — Fase 8: Consumo por Agente e Detecção de Loops
- **Objetivo:** mostrar qual agente e qual passo consumiram mais contexto e onde a execução andou em círculos.
- **Alterações realizadas:** evento `usage.reported` nos três adaptadores e tabela `usage_records`; soma por agente, passo, modelo e turno; preços e limites em Opções; detecção de edição repetida, mesmo erro e vaivém; selo nos nós do grafo, painel de consumo com linha do tempo e linhas novas na comparação.
- **Decisões:** [ADR-0015](../docs/decisions/ADR-0015-token-usage-and-loop-detection.md) e DEC-023.
- **Testes:** `tests/node/session-usage.test.ts`, `tests/node/loop-detection.test.ts` e `tests/ui/usage.test.tsx`, além da suíte completa.
- **Limitações:** ainda não conferido com sessões reais do dia a dia.

## 2026-12-22 — Fase 8: Captura em Tempo Real, Polimento da Interface e Ambiente para Contribuição
- **Alterações realizadas:** subagentes e respostas do Claude Code e do Codex em tempo real; ferramentas do Antigravity pelo transcript; máscara de segredos; polimento de navegação, tipografia e estados da interface; versão 0.1.1; instalador e ZIP para Windows; `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` e modelo de pull request; plano de handoff entre harnesses.
- **Decisões:** [ADR-0014](../docs/decisions/ADR-0014-transcripts-as-primary-source-and-real-time-capture.md), DEC-019, DEC-020 e DEC-021.
- **Testes:** `tests/node/transcript-live-behavior.test.ts`, `tests/node/antigravity-live-behavior.test.ts` e `tests/node/secret-masking.test.ts`, além da suíte completa. O mantenedor testou o aplicativo empacotado no Windows.
- **Limitações:** aplicativo empacotado não validado no Linux; executáveis sem assinatura.

## 2026-12-22 — Fase 8: Adaptadores Claude Code e Codex
- **Objetivo:** capturar sessões das duas ferramentas sem alterar arquivos nem gastar tokens.
- **Alterações realizadas:** leitor de transcripts e formatação de payloads extraídos do adaptador Antigravity para `src/adapters/harness/transcript/`; `PassiveTranscriptAdapter`; descoberta e tradução em `src/adapters/harness/claude-code/` e `src/adapters/harness/codex/`; métodos de integração genéricos no preload; `src/modules/monitoring/IntegrationPanel.tsx` com seletor de ferramenta; `src/app/useLiveCaptureSync.ts` com várias integrações.
- **Decisões:** [ADR-0013](../docs/decisions/ADR-0013-passive-claude-code-and-codex-capture.md) e DEC-018.
- **Testes:** `tests/node/transcript-adapters.test.ts`, com fixtures em `tests/fixtures/`, além dos testes de IPC, preload e interface.
- **Limitações:** formatos antigos e Windows sem execução real; ver [claude-code.md](../docs/integrations/claude-code.md) e [codex.md](../docs/integrations/codex.md).

## 2026-12-18 — Fase 7: Histórico Analítico, Comparação de Execuções, Relatórios e Controles de Retenção
- **Data:** 2026-12-18
- **Alterações realizadas:** Integração fast-forward da Fase 6 em `main` (`84ce1bc`) e implementação completa da Fase 7 em `feat/phase-7-history` (todos os 12 módulos arquiteturais ativos): `ADR-0012` + atualizações em `docs/data/local-persistence.md`, `docs/testing/strategy.md` e `docs/README.md`; domínio puro modularizado em `src/core/domain/history-analytics.ts` e `src/core/domain/history-reports.ts` (`history-analytics` ativo em `modules.ts`, `MAX_ANALYTICS_EVENTS = 25_000`, `eventsOmittedByTruncation`, duração `native`/`elapsed_active`/`observed_span`, falhas, ferramentas, comparação com deltas e tabela por ferramenta, recomendações e relatórios Markdown com `sanitizeMarkdownInline`/`escapeMarkdownCell`, sem tokens/custo nem métricas de skills, e `history-reports.ts` usando apenas `import type`); porta `HistoryRepositoryPort` e casos de uso `src/core/use-cases/history-analytics.ts`; `SqliteHistoryRepository` sobre `node:sqlite` (`schemaVersion = 3`, zero novas migrações, `json_valid(data_json) = 1`, filtro por data via subconsulta indexada em `sessions` e `session_id IS NULL`, busca dos `maxEvents + 1` eventos mais recentes invertidos para ordem cronológica, pesquisa paginada com escape `LIKE`, tamanho em disco `sqlite` + `-wal` + `-shm`, exclusão transacional preservando `ingestion_cursors`), `event-row-mapper.ts` compartilhado com `sqlite-event-repository.ts`, e `safe-export-writer.ts` com escrita atômica (`.tmp` exclusivo `O_CREAT | O_EXCL | NOFOLLOW_FLAG`, `0o600`, limpeza em erro, revalidação de symlink e `renameSync`) para `.md` e `.json` em streaming; 7 novos canais IPC invoke (`history:*`, total **53 invoke + 1 push**, `54` métodos no bridge); UI mineral em `src/modules/history/{HistoryWorkspacePanel,HistoryOverviewSection,HistoryCompareAndSearchSections,history-formatters,index}.{ts,tsx}` com `HistoryIcon`, filtro rápido em `ProjectsRail.tsx`, atalho `Histórico e métricas · Ativo · F7` no `RightDrawer.tsx`, aba `Histórico` e tag `Fase 7` em `MonitoringStage.tsx`. Zero novas dependências.
- **Arquivos afetados:** `docs/decisions/ADR-0012-analytical-history-comparison-and-retention.md`, `docs/{README,data/local-persistence,product/roadmap,testing/strategy}.md`, `README.md`, `src/core/{domain/history-analytics,domain/history-reports,domain/modules,ports/history-repository-port,use-cases/history-analytics}.ts`, `src/infrastructure/{filesystem/safe-export-writer,persistence/event-row-mapper,persistence/sqlite-database,persistence/sqlite-event-repository,persistence/sqlite-history-repository,persistence/sqlite-persistence}.ts`, `src/shared/{components/Icons.tsx,ipc/channels.ts,ipc/contracts.ts}`, `src/preload/index.ts`, `src/main/{bootstrap,ipc-handlers}.ts`, `src/modules/{history/HistoryCompareAndSearchSections.tsx,history/HistoryOverviewSection.tsx,history/HistoryWorkspacePanel.tsx,history/history-formatters.ts,history/index.ts,monitoring/MonitoringStage.tsx,projects/ProjectsRail.tsx,settings/RightDrawer.tsx}`, `src/app/{App.tsx,styles/app.css}`, `tests/node/{history-analytics-domain,history-volume,ipc-handlers,preload}.test.ts`, `tests/ui/app-shell.test.tsx`, `.agent-control/*`.
- **Justificativa:** Entregar a Fase 7 do roadmap com histórico analítico honesto, comparação de execuções, relatórios/planos de melhoria e controles locais de retenção sem adicionar dependências nem migrações SQLite.
- **Testes / verificações executados:** `npm run lint` (144 arquivos, 0 erros, 0 warnings), `npm run typecheck` (0 erros), `npm run test` (27 arquivos, **128/128 passando**, incluindo teste de volume com 12.300 eventos / 60 sessões, truncamento, filtro de data estreito, falha atômica de exportação e autoconsistência em `.agent-control/`), `npm run build` (sucesso em `out/`), smoke test Electron ao vivo (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0`) e Code Review independente em 2 rodadas (Rodada 1: `REPROVADO` — `0` crítico, `1` alto, `5` médio, `6` baixo, todos corrigidos em `2f27f3b`; Rodada 2: **`APROVADO`** — `0` crítico, `0` alto, `0` médio, `2` baixo não bloqueantes registrados em `TODO.md`).
- **Resultado:** Aprovado e concluído localmente (sem `push`; validação Linux pendente).
- **Commits (`feat/phase-7-history`):**
  - `58ac3e0` — `docs(adr): record history analytics, comparison, retention controls, and volume strategy`
  - `fe61282` — `feat(core): add history analytics domain, execution comparison, and improvement plan builders`
  - `c3471e6` — `feat(history): add sqlite analytics repository, streaming exports, phase 7 ipc, and volume tests`
  - `48d5b3f` — `feat(app): add analytical history workbench, execution comparison, event search, and improvement reports`
  - `2f27f3b` — `fix(history): address phase 7 code review findings`

## 2026-12-18 — Fase 6: Gateway de IA, Questionário Adaptativo, Edição por Diff e Transparência de Escopo
- **Data:** 2026-12-18
- **Alterações realizadas:** Integração fast-forward da Fase 5 em `main` (`e7806af`) e implementação completa da Fase 6 em `feat/phase-6-ai`: `ADR-0011`; domínio puro `src/core/domain/ai.ts` (`ai-gateway` ativo em `modules.ts`, catálogo base para `google-gemini` `gemini-4-hydrogen`, `openai` e `anthropic`, `normalizeOrRejectModelId` com remoção prévia de `models/` e rejeição de legados Gemini, `createAiRequestId`, construtores determinísticos de prompt/escopo e parsers estritos de 3–10 perguntas, skill gerada e edição Markdown com checagem de `512 KB` pós-`\n`); porta `AiGatewayPort`; `HttpAiGateway` exclusivamente no processo principal via `fetch` nativo (allowlist fixa HTTPS, `google-gemini` `v1/interactions` `store: false`, `openai` `v1/chat/completions` `store: false`, `anthropic` `v1/messages`, `redirect: 'error'`, leitura limitada a `1 MB`, timeout `60 s`, `AbortController`, proteção anti-TOCTOU `expectedConfig` → `AI_CONFIG_CHANGED`, `redactSecret`, `listRemoteModels` sob demanda cacheado em `app_preferences` e `cancelAll()` no `shutdown`); 7 novos canais IPC invoke (`ai:*`, total **46 invoke + 1 push**, `47` métodos no preload) exigindo `confirmed === true` nas 4 chamadas externas e usando `safeAiLogger`; UI `unslop` com `AiScopeDisclosureCard`, `AiAssistedEditBar` (edição direta sem questionário para skills e documentos de memória com diff unificado e aplicação na pilha de Undo sem gravar em disco), `AiSettingsSection`, `AiCreateSkillPanel` (wizard de 3 etapas com questionário adaptativo de 3–10 perguntas somente na criação, classificação em 10 padrão ou própria, preview Visual/Raw, gravação `O_EXCL` + `createdTargetRef`), `SparklesIcon`, atalho `Criar skill (IA) · Ativo · F6` e tag `Fase 6`; e correção dos 2 achados `BAIXO` da Fase 5 (`skills-terminal-runner.ts` e `SkillsTerminalPanel.tsx`). Zero novas dependências; `schemaVersion = 3`.
- **Arquivos afetados:** `docs/decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md`, `docs/{README,interface/skills-and-editor,product/roadmap,security/privacy}.md`, `README.md`, `src/core/{domain/ai,domain/modules,ports/ai-gateway-port}.ts`, `src/adapters/ai/{http-ai-gateway,index}.ts`, `src/infrastructure/process/skills-terminal-runner.ts`, `src/shared/{components/AiAssistedEditBar.tsx,components/AiScopeDisclosureCard.tsx,components/Icons.tsx,ipc/channels.ts,ipc/contracts.ts}`, `src/preload/index.ts`, `src/main/{bootstrap,index,ipc-handlers}.ts`, `src/modules/{context/MemoryWorkspacePanel.tsx,monitoring/MonitoringStage.tsx,settings/AiSettingsSection.tsx,settings/CredentialsSection.tsx,settings/RightDrawer.tsx,skills/AiCreateSkillPanel.tsx,skills/SkillsTerminalPanel.tsx,skills/SkillsWorkspacePanel.tsx,skills/index.ts}`, `src/app/{App.tsx,styles/app.css}`, `tests/node/{ai-domain,http-ai-gateway,ipc-handlers,preload}.test.ts`, `tests/ui/app-shell.test.tsx`, `.agent-control/*`.
- **Justificativa:** Entregar a Fase 6 do roadmap com autoria opcional assistida por IA, transparência rigorosa de escopo e zero vazamento de credenciais.
- **Testes / verificações executados:** `npm run lint` (131 arquivos, 0 erros, 0 warnings), `npm run typecheck` (0 erros), `npm run test` (25 arquivos, **120/120 passando**), `npm run build` (sucesso em `out/`), smoke test Electron ao vivo (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0`) e Code Review independente em 2 rodadas (Rodada 1: `APROVADO COM RESSALVAS` — `0` crítico, `0` alto, `5` médio, `4` baixo, todos corrigidos em `9318831`; Rodada 2: **`APROVADO`** — `0` crítico, `0` alto, `0` médio, `0` baixo).
- **Resultado:** Aprovado e concluído localmente (sem `push`; validação Linux pendente).
- **Commits (`feat/phase-6-ai`):**
  - `b59766a` — `docs(adr): record ai gateway providers, adaptive questionnaire, and scope transparency`
  - `b694aa4` — `feat(core): add ai domain catalog, deterministic scope builders, and output validators`
  - `0148f91` — `feat(ai): implement main-process http ai gateway, cancellation, and phase 6 ipc`
  - `d1696d9` — `feat(app): add ai provider settings, adaptive skill wizard, assisted diff editor, and scope disclosure`
  - `9318831` — `fix(ai): address phase 6 code review findings`

---

## 2026-12-18 — Fase 5: Biblioteca de Skills, Terminal Real e Credential Store
- **Data:** 2026-12-18
- **Alterações realizadas:** Integração fast-forward da Fase 4 em `main` (`b861457`) e implementação completa da Fase 5 em `feat/phase-5-skills`: `ADR-0010`; domínio puro `src/core/domain/skills.ts` (`skills-manager` ativo em `modules.ts`, 10 categorias padrão + personalizadas, slugify, extração de metadados, `detectSkillConflicts`, `buildNpxSkillsAddCommand` e tipos do terminal), `src/core/domain/credentials.ts` (rejeitando `__proto__`/`constructor`/`prototype`), `CredentialStorePort` e `src/shared/utils/ansi.ts`; `MarkdownSkillsStore` (`<dataDir>/skills/global/` e `<project.rootPath>/.agents/skills/`, layout canônico + descoberta `npx skills add`, CRUD, `O_NOFOLLOW`, `O_EXCL`, exclusão segura, `copy`/`move` recusando `NON_EMPTY_SKILL_DIR`, import/export com bloqueio de `.git` pós-`realpathSync.native`, `.MD` case-insensitive e `512 KB`); `SkillsTerminalRunner` (`spawn(command, [], { shell: true, windowsHide: true, detached: !isWin })`, `cwd` resolvido no `main`, linha única, `child.stdin.on('error')`, `finalized` idempotente, `#stopReason`, `taskkill.exe /T /F` antes de `child.kill()` no Windows, `SIGKILL` fallback no POSIX, throttle `40 ms`, buffer `256 KB` e `stopAll()`); `SafeStorageCredentialStore` (`electron.safeStorage` recusando `basic_text`/`unknown`, cofre `0o600` com `O_NOFOLLOW`, limite `1 MB` e `Object.create(null)`, apenas referências em `app_preferences`, `schemaVersion = 3`); 17 canais IPC invoke + 1 canal push `skills:terminal:event` (total 39 invoke + 1 push, `onSkillsTerminalEvent` sem vazar `IpcRendererEvent`, IPC de credenciais estritamente write-only com `safeCredLogger`, `readErrorCode` e `resolveScopedProject` unificados); editor `MarkdownEditorPane` compartilhado em `src/shared/components/`; correção dos 2 `BAIXO` da Fase 4 em `MemoryWorkspacePanel.tsx`; `SkillsWorkspacePanel`, `SkillsTerminalPanel`, `CredentialsSection` no `RightDrawer`, aba `Skills` em `MonitoringStage` e tag `Fase 5`. Zero novas dependências.
- **Arquivos afetados:** `docs/decisions/ADR-0010-skills-library-terminal-and-credentials.md`, `docs/{README,interface/skills-and-editor,product/roadmap,security/privacy}.md`, `README.md`, `src/core/{domain/credentials,domain/modules,domain/skills,ports/credential-store-port}.ts`, `src/shared/{components/Icons.tsx,components/MarkdownEditorPane.tsx,ipc/channels.ts,ipc/contracts.ts,utils/ansi.ts}`, `src/infrastructure/{credentials/*,filesystem/index.ts,filesystem/markdown-skills-store.ts,process/*}`, `src/preload/index.ts`, `src/main/{bootstrap,index,ipc-handlers}.ts`, `src/modules/{context/*,monitoring/MonitoringStage.tsx,settings/CredentialsSection.tsx,settings/RightDrawer.tsx,skills/*}`, `src/app/{App.tsx,styles/app.css}`, `tests/node/{credential-store,ipc-handlers,markdown-skills-store,preload,skills-domain,skills-terminal-runner}.test.ts`, `tests/ui/app-shell.test.tsx`, `.agent-control/*`.
- **Justificativa:** Entregar a Fase 5 do roadmap com administração local de skills, terminal real e cofre de credenciais nativo pronto para a Fase 6 (IA).
- **Testes / verificações executados:** `npm run lint` (122 arquivos, 0 erros, 0 warnings), `npm run typecheck` (0 erros), `npm run test` (23 arquivos, **104/104 passando**), `npm run build` (sucesso em `out/`), smoke test Electron ao vivo (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0`) e Code Review independente em 2 rodadas (Rodada 1: `REPROVADO` — 2 `ALTO`, 8 `MÉDIO`, 9 `BAIXO`, todos corrigidos em `c8b0105`; Rodada 2: **`APROVADO`** — `0` crítico, `0` alto, `0` médio, `2` baixo não bloqueantes registrados em `TODO.md`).
- **Resultado:** Aprovado e concluído localmente (sem `push`; validação Linux pendente).
- **Commits (`feat/phase-5-skills`):**
  - `718cca6` — `docs(adr): record skills library paths, real terminal, and os credential store`
  - `547912d` — `feat(core): add skills domain, conflict detector, credential port, and ansi sanitizer`
  - `2427277` — `feat(ipc): add skills store, real terminal runner, os credential store, and phase 5 ipc`
  - `9c0dc92` — `feat(app): add skills library workbench, terminal drawer, and os credential store ui`
  - `c8b0105` — `fix(skills): address phase 5 code review findings`

---

## 2026-12-18 — Fase 4: Memória Operacional, Editor Visual/Raw e Validação de Consistência
- **Data:** 2026-12-18
- **Alterações realizadas:** Integração fast-forward da Fase 3 em `main` (`0b9af23`) e implementação completa da Fase 4 em `feat/phase-4-memory`: `ADR-0009` (caminhos `<dataDir>/memory/` global/central vs `.agent-control/` local, template alinhado em 7 mínimos + 4 complementares, editor Visual/Raw seguro e diagnóstico de consistência somente leitura); domínio puro `src/core/domain/context-memory.ts` (`context-manager` ativo em `modules.ts`), `UpdateProjectMemoryLocationUseCase` (reutilizando `projects.memory_location`, `schemaVersion = 3`), parser Markdown seguro `src/shared/utils/markdown-parser.ts` (zero `dangerouslySetInnerHTML`, `sanitizeHref` com allowlist e bloqueio de controles ASCII e formas protocol-relative/mistas); `MarkdownMemoryStore` (`initializeStructure` cria apenas diretórios sem inventar `.md`, `openNoFollow` com `O_NOFOLLOW` e `ELOOP`/`EMLINK` → `SYMLINK_BLOCKED`, `probeSlotStatus` com `StringDecoder('utf8')` em chunks de 4 KB expondo `too_large` para `> 512 KB`, `createOnly` com `O_EXCL`, rejeição de traversal/`:`/`-`/`.md`/reservados Windows, `truncated` opcional e `validateProjectConsistency` somente leitura); 6 canais IPC seguros (`context:*`, total 22) + preload; `MarkdownRenderer`, `MarkdownEditorPane` (abas estilo VS Code, confirmação inline ao fechar aba suja, modo Visual por padrão para arquivos existentes e Raw para novos vazios, modo Raw no menu `⋯`, `Copiar` sempre copiando Markdown bruto, `Desfazer`/`Refazer` até 100 estados, `Ctrl+S`) e `MemoryWorkspacePanel` (`contextVersionRef`, `pendingOps`, `tabsByContextRef` LRU 10, preservação de edições concorrentes durante `save`, preservação entre abas principais via `.memory-tab-host[hidden]` em `MonitoringStage`, atalho ativo em `RightDrawer` e tag `Fase 4`). Zero novas dependências.
- **Arquivos afetados:** `docs/decisions/ADR-0009-operational-memory-editor-and-consistency.md`, `docs/{README,architecture/operational-context,product/roadmap}.md`, `README.md`, `src/core/{domain/context-memory,domain/modules,use-cases/manage-projects}.ts`, `src/shared/{components/Icons.tsx,components/MarkdownRenderer.tsx,ipc/channels.ts,ipc/contracts.ts,utils/markdown-parser.ts}`, `src/infrastructure/filesystem/{index,markdown-memory-store}.ts`, `src/preload/index.ts`, `src/main/{bootstrap,index,ipc-handlers}.ts`, `src/modules/{context/*,monitoring/MonitoringStage.tsx,settings/RightDrawer.tsx}`, `src/app/{App.tsx,styles/app.css}`, `tests/node/{context-memory,ipc-handlers,markdown-memory-store,markdown-parser,preload}.test.ts`, `tests/ui/app-shell.test.tsx`, `.agent-control/*`.
- **Justificativa:** Entregar a Fase 4 do roadmap com memória operacional persistente em Markdown para agentes e editor reutilizável na Fase 5 (Skills).
- **Testes / verificações executados:** `npm run lint` (107 arquivos, 0 erros, 0 warnings), `npm run typecheck` (0 erros), `npm run test` (19 arquivos, **84/84 passando**, incluindo autoconsistência em `.agent-control/` com `0` divergências), `npm run build` (sucesso em `out/`), smoke test Electron ao vivo (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0`) e Code Review independente em 2 rodadas (Rodada 1: `REPROVADO` — 3 `ALTO`, 6 `MÉDIO`, 4 `BAIXO`, todos corrigidos em `853ef92`; Rodada 2: **`APROVADO`** — `0` crítico, `0` alto, `0` médio, `2` baixo não bloqueantes registrados em `TODO.md`).
- **Resultado:** Aprovado e concluído localmente (sem `push`; validação Linux pendente).
- **Commits (`feat/phase-4-memory`):**
  - `7287263` — `docs(adr): record operational memory paths, markdown editor, and consistency diagnostics`
  - `7bb9cb8` — `feat(core): add operational memory domain, consistency analyzer, and safe markdown parser`
  - `978dbae` — `feat(ipc): add markdown memory store, consistency inspection, and phase 4 ipc channels`
  - `ec1f3ca` — `feat(app): add markdown memory workbench, visual-raw editor, onboarding, and consistency ui`
  - `853ef92` — `fix(context): address phase 4 code review findings`

---

## 2026-12-18 — Fase 3: Fluxograma, Layouts Selecionáveis, Inspetor Lateral e Árvore/Diffs
- **Data:** 2026-12-18
- **Alterações realizadas:** Integração fast-forward da Fase 2 em `main` (`e6216c8`) e implementação completa da Fase 3 em `feat/phase-3-flowchart`: `ADR-0007` (motor SVG/React sem dependências + 3 layouts) e `ADR-0008` (árvore sob demanda e diffs honestos via Git `HEAD`); projeção pura `projectSessionGraph` (`src/core/domain/session-graph.ts`), `computeUnifiedTextDiff` (`Int32Array` LCS limitado a `600.000` células), `GetSessionGraphUseCase` (paginação até `5.000` eventos + `order: 'desc'` em `EventQueryFilter` / `SqliteEventRepository` para os 200 eventos `file.*` mais recentes por tipo), `SqlitePreferencesRepository` sobre `app_preferences` (`schemaVersion = 3`), `project-files-inspector.ts` (`entriesTruncated`/`depthTruncated` independentes, `--show-toplevel`, `cat-file -t === 'blob'`, `256 KB`, binário, removido rastreado, rejeição de traversal/`:`/symlinks, suporte a `[...slug].ts`), 5 novos canais IPC (`sessions:get-graph`, `preferences:get/set-graph-layout`, `files:list-tree`, `files:get-diff`), `graph-layouts.ts` (`hierarchy`, `swimlanes`, `radial` com separação geométrica `22px`), `SessionGraphCanvas` (canvas escurecido no estado vazio, `<title>` + papel implícito `graphics-document`, `prefers-reduced-motion`), `GraphInspectorPanel` (`Mensagens`, `Ferramentas` com expandir/resumir comando e `<details>`, `Arquivos` com `Ver diff`, `Histórico`), `ProjectFilesPanel` (`harness` vs `filesystem`), sessões selecionáveis em `ProjectsRail`, seletor persistido em `RightDrawer` e barra de status técnica persistente em `MonitoringStage`. Zero novas dependências.
- **Arquivos afetados:** `docs/decisions/ADR-0007..0008`, `docs/{README,interface/experience-and-visualization,product/roadmap}.md`, `README.md`, `src/core/{domain/modules,domain/event-query,domain/project-files,domain/session-graph,ports/persistence-port,use-cases/get-session-graph}.ts`, `src/infrastructure/{filesystem/index,filesystem/project-files-inspector,persistence/index,persistence/sqlite-event-repository,persistence/sqlite-preferences-repository}.ts`, `src/shared/{components/Icons.tsx,ipc/channels.ts,ipc/contracts.ts}`, `src/preload/index.ts`, `src/main/{bootstrap,index,ipc-handlers}.ts`, `src/modules/{graph/*,files/*,monitoring/MonitoringStage.tsx,projects/ProjectsRail.tsx,settings/RightDrawer.tsx}`, `src/app/{App.tsx,styles/app.css}`, `tests/node/{graph-layouts,ipc-handlers,preload,project-files-inspector,session-graph,text-diff-and-preferences}.test.ts`, `tests/ui/app-shell.test.tsx`, `.agent-control/*`.
- **Justificativa:** Entregar a Fase 3 do roadmap tornando execuções multiagente visualmente compreensíveis, inspecionáveis e acompanhadas de árvore de arquivos e diffs honestos.
- **Testes / verificações executados:** `npm run lint` (98 arquivos, 0 erros, 0 warnings), `npm run typecheck` (0 erros), `npm run test` (16 arquivos, **69/69 passando**), `npm run build` (sucesso em `out/`), smoke test Electron ao vivo (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0`) e Code Review independente em 3 rodadas (Rodada 1: 2 `ALTO`, 8 `MÉDIO`, 4 `BAIXO` corrigidos em `e5012a1`; Rodada 2: 1 `ALTO` de regressão `truncated` compartilhado + 1 `BAIXO` corrigidos em `929b16c`; Rodada 3: **`APROVADO`** — `0` crítico, `0` alto, `0` médio, `0` baixo).
- **Resultado:** Aprovado e concluído localmente (sem `push`; validação Linux pendente).
- **Commits (`feat/phase-3-flowchart`):**
  - `244b4d6` — `docs(adr): record session graph layouts and honest file diff decisions`
  - `3c17f92` — `feat(core): add session graph projection, bounded text diff, and preferences repository`
  - `79d6b23` — `feat(ipc): add session graph, layout preferences, file tree, and honest git diff channels`
  - `ed50289` — `feat(app): implement session flowchart, selectable layouts, inspector, and file diff viewer`
  - `e5012a1` — `fix(graph): address phase 3 code review findings`
  - `929b16c` — `fix(filesystem): separate depth and entry truncation flags and reuse unavailableDiff`

---

## 2026-12-18 — Fase 2: Integração Antigravity (Hooks, Transcripts, IPC e UI)
- **Data:** 2026-12-18
- **Alterações realizadas:** Integração fast-forward da Fase 1 em `main` (`3f52f34`) e implementação completa da Fase 2 em `feat/phase-2-antigravity`: registro de `ADR-0006` e atualização de `docs/integrations/antigravity.md`; contratos de integração (`src/core/domain/integration.ts`, `HarnessAdapterPort`, `IntegrationRepositoryPort`, `integration-manager` e `adapters` ativos); migração SQLite `0003_project_integrations` e `SqliteIntegrationRepository`; adaptador híbrido `AntigravityAdapter` (`hooks-configurator`, `collector-template`, `hook-parser`, `transcript-parser`, `parser-utils`, `session-discovery`) com configuração assistida e autorização explícita (`authorized === true`), preservação do backup `.bak` original, preview de remoção da regra diagnóstica, descarte de `input_tokens`/`cache_read_tokens`/`output_tokens`, deduplicação híbrida de `tool.*`, reconstrução de `pendingTools` pós-restart, validação `realpathSync` de diretórios intermediários, bloqueio de symlinks quebrados, ampliação de `SHELL_META_REGEX` (`%`, `!`, `^`, `\0`), sanitização YAML, teto `MAX_BATCH_BYTES = 4 MB` e diagnósticos para eventos rejeitados; refatoração `registerAuthorizedHandler` + 5 canais IPC `integrations:antigravity:*`; painel `AntigravityPanel` (`unslop`) com autorização em duas etapas, aviso de tokens em `Diagnóstico`, confirmação inline de remoção e `runAction` sem race condition ao trocar de projeto; 3 fixtures reais anonimizadas em `tests/fixtures/antigravity/`. Zero novas dependências.
- **Arquivos afetados:** `docs/decisions/ADR-0006-antigravity-integration.md`, `docs/{README,integrations/antigravity,product/roadmap}.md`, `README.md`, `src/core/{domain/integration,domain/modules,ports/adapter-port,ports/persistence-port}.ts`, `src/infrastructure/persistence/{index,migrations/0003_project_integrations,migrations/index,sqlite-integration-repository}.ts`, `src/adapters/harness/antigravity/*`, `src/shared/ipc/*`, `src/preload/index.ts`, `src/main/{bootstrap,index,ipc-handlers}.ts`, `src/modules/monitoring/{AntigravityPanel,MonitoringStage}.tsx`, `src/app/styles/app.css`, `tests/fixtures/antigravity/*`, `tests/node/{antigravity-adapter,event-core-persistence,ipc-handlers,persistence-migrations,preload}.test.ts`, `tests/ui/app-shell.test.tsx`, `.agent-control/*`.
- **Justificativa:** Entregar a Fase 2 do roadmap com captura real do Antigravity, sem eventos inventados e sem coletar métricas de tokens.
- **Testes / verificações executados:** `npm run lint` (85 arquivos, 0 erros), `npm run typecheck` (0 erros), `npm run test` (12 arquivos, 54/54 passando), `npm run build` (sucesso em `out/`), smoke test Electron ao vivo (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0`) e Code Review independente em 2 rodadas (Rodada 1: `REPROVADO` — 3 `ALTO`, 6 `MÉDIO`, 4 `BAIXO`, todos corrigidos em `2db5454`; Rodada 2: **`APROVADO`** — `0` crítico, `0` alto, `0` médio, `1` baixo não bloqueante).
- **Resultado:** Aprovado e concluído localmente (sem `push`; validação Linux pendente).
- **Commits (`feat/phase-2-antigravity`):**
  - `a436c32` — `docs(adr): record antigravity hooks and transcript integration mechanism`
  - `37ff596` — `feat(core): add integration contracts, detail profiles, and migration 0003`
  - `ac21b11` — `feat(antigravity): implement adapter, hooks configurator, transcript parser, and e2e fixtures`
  - `129aa28` — `feat(app): add antigravity authorization flow, detail profiles, and ipc sync`
  - `5e82166` — `fix(antigravity): restrict hook transcript paths to brain dirs and block broken symlinks`
  - `2db5454` — `fix(antigravity): address phase 2 code review findings`

---

## 2026-12-18 — Fase 1: Core de Eventos, Ingestão Incremental e File Watcher
- **Data:** 2026-12-18
- **Alterações realizadas:** Integração fast-forward da Fase 0 em `main` (`3515e78`) e implementação completa da Fase 1 em `feat/phase-1-event-core`: contrato canônico `CanonicalEvent`, validação runtime (normalização UTC, rejeição de rollover), filtro de privacidade, deduplicação determinística, migração SQLite `0002_event_core` (`sessions`, `events`, `ingestion_cursors`), repositórios parametrizados, casos de uso (`IngestEventsUseCase`, `RegisterProjectUseCase`, `ListProjectsUseCase`, `QueryEventsUseCase`, `ListSessionsUseCase`), `IncrementalJsonlIngestor` (fd único anti-TOCTOU, truncamento/rotação inclusive `< 512` bytes, diagnósticos atômicos), `LocalFileObserver` (`lstatSync` sem symlinks, fallback não-recursivo, tratamento de diretórios, rename inferido), `WatcherCoordinator`, 6 canais IPC seguros e UI de registro de projetos/sessões/eventos persistidos (`unslop`). Zero novas dependências.
- **Arquivos afetados:** `src/core/{domain,events,ports,use-cases}/*`, `src/infrastructure/{persistence,filesystem}/*`, `src/main/*`, `src/preload/index.ts`, `src/shared/ipc/*`, `src/app/*`, `src/modules/{monitoring,projects}/*`, `tests/node/*`, `tests/ui/app-shell.test.tsx`, `README.md`, `docs/product/roadmap.md`, `.agent-control/*`.
- **Justificativa:** Entregar a Fase 1 do roadmap com eventos reais persistidos e consultáveis, mantendo fronteiras modulares e segurança IPC/filesystem.
- **Testes / verificações executados:** `npm run lint` (73 arquivos, 0 erros, 0 warnings), `npm run typecheck` (0 erros), `npm run test` (11 arquivos, 42/42 passando), `npm run build` (sucesso), smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=2`, `SMOKE_DB_CREATED=True`, exit code `0`) e Code Review independente em 2 rodadas (Rodada 1: 4 `ALTO`, 7 `MÉDIO`, 4 `BAIXO` corrigidos; Rodada 2: `APROVADO COM RESSALVAS` — `0` crítico, `0` alto, `1` médio corrigido em seguida, `2` baixo não bloqueantes).
- **Resultado:** Concluído localmente (sem `push`; validação Linux pendente).
- **Commits (`feat/phase-1-event-core`):**
  - `17616af` — `feat(events): add canonical event contract, runtime validator, privacy filter, and deduplication`
  - `57f1434` — `feat(core): implement event ingestion, session tracking, and migration 0002`
  - `1263f7d` — `feat(filesystem): add cursor-based incremental ingestor and local file observer`
  - `71ecc7e` — `feat(app): wire project registration, file watcher events, and phase 1 event inspector`
  - `11edce6` — `fix(core): harden ingestion atomicity, session isolation, symlinks, and ui race guard`

---

## 2026-12-18 — Fase 0: Fundação (Runtime Desktop, Persistência SQLite e Scaffold Modular)
- **Data:** 2026-12-18
- **Alterações realizadas:** Conclusão integral da Fase 0 na branch `feat/phase-0-foundation` (após commit de `.agent-control/` em `main` @ `2b24d64`): criação de `ADR-0004` e `ADR-0005`; configuração de `.gitignore`, `package.json`, `tsconfig*.json` com isolamento entre Node e Web, `electron.vite.config.ts` (preload `.cjs` para `sandbox: true` + plugin Vite `html-csp-production`), `vitest.config.ts` e `biome.json`; implementação do núcleo `src/core` (`modules`, `project`, `system-status`, portas e `GetSystemHealthUseCase`); persistência SQLite via `node:sqlite` (`WAL`, `foreign_keys = ON`, `MigrationRunner` transacional com checksum SHA-256 normalizado `CRLF` → `LF`, `0001_initial_foundation` e `SqliteProjectRepository` parametrizado); processo principal Electron (`bootstrap`, `window`, `ipc-handlers` com validação estrita de origem `file://`, frame principal, `requestSingleInstanceLock`, CSP dev e smoke test); preload isolado; shell React inicial de monitoramento seguindo a paleta mineral e a skill `unslop`; e correção integral dos 13 achados (2 `ALTO`, 7 `MÉDIO`, 4 `BAIXO`) do Code Review independente.
- **Arquivos afetados:** `docs/decisions/ADR-0004..0005`, `docs/{README,architecture/overview,data/local-persistence,operations/development-and-build,product/roadmap}.md`, `README.md`, `.gitignore`, `package.json`, `package-lock.json`, `tsconfig*.json`, `electron.vite.config.ts`, `vitest.config.ts`, `biome.json`, `src/**/*`, `tests/node/*`, `tests/ui/app-shell.test.tsx`, `.agent-control/*`.
- **Justificativa:** Entregar a fundação compilável, testável e executável do monólito modular local exigida pela Fase 0 do roadmap, sem addons C++ ou toolchain Rust.
- **Testes / verificações executados:** `npm run lint` (51 arquivos, 0 erros, 0 warnings), `npm run typecheck` (0 erros), `npm run test` (7 arquivos, 27/27 passando), `npm run build` (sucesso em `out/`), smoke test real do Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=1`, `SMOKE_DB_CREATED=True`, exit code `0`) e Code Review independente em 2 rodadas (`APROVADO`: `0` crítico, `0` alto, `0` médio, `1` baixo não bloqueante).
- **Resultado:** Aprovado e concluído localmente (sem `push`; validação Linux pendente em CI/ambiente alvo).
- **Commits:**
  - `main`: `2b24d64` — `docs: add operational memory structure`
  - `feat/phase-0-foundation`: `6871d81` — `docs(adr): record desktop runtime and local sqlite decisions`
  - `feat/phase-0-foundation`: `c4f17a7` — `chore: configure electron-vite, typescript, biome, and vitest`
  - `feat/phase-0-foundation`: `93bf026` — `feat(persistence): implement sqlite storage, transactional migrations, and core ports`
  - `feat/phase-0-foundation`: `d5ea4b9` — `feat(app): add electron runtime shell, secure ipc bridge, and phase 0 monitoring ui`
  - `feat/phase-0-foundation`: `141ad39` — `fix(security): harden electron ipc, csp, migrations, and layer boundaries`

---

## 2026-12-18 — Inicialização da Memória Operacional (`.agent-control/`)
- **Data:** 2026-12-18
- **Alterações realizadas:** Auditoria integral dos 19 arquivos Markdown existentes no repositório (`README.md` + 18 arquivos em `docs/`), inspeção do estado Git (`main` @ `6841d61`, zero código-fonte) e criação da estrutura inicial de memória operacional em `.agent-control/` com 11 arquivos. Nenhuma funcionalidade de aplicativo, código-fonte, dependência ou arquivo de configuração foi criado ou alterado.
- **Arquivos afetados:**
  - `.agent-control/README.md`
  - `.agent-control/PROJECT_CONTEXT.md`
  - `.agent-control/ARCHITECTURE.md`
  - `.agent-control/CURRENT_STATE.md`
  - `.agent-control/DECISIONS.md`
  - `.agent-control/TODO.md`
  - `.agent-control/IMPLEMENTATION_HISTORY.md`
  - `.agent-control/AGENT_INSTRUCTIONS.md`
  - `.agent-control/design/DESIGN_SYSTEM.md`
  - `.agent-control/design/UI_UX.md`
  - `.agent-control/logs/activity.md`
- **Justificativa:** Estabelecer memória operacional persistente antes do início da Fase 0 para preservar decisões, estado real, lacunas documentais e regras permanentes (incluindo versionamento incremental) entre sessões de desenvolvimento.
- **Testes / verificações executados:** Não há suíte de testes automatizados no repositório. Executadas verificações de existência/tamanho dos 11 arquivos, ausência de caminhos locais pessoais, preservação intacta dos arquivos rastreados (`git status --short`) e manutenção do `HEAD` (`git log -n 1 --oneline`).
- **Resultado:** Concluído com sucesso (apenas documentação operacional; 0% de código de software implementado).
- **Commit:** *Nenhum nesta sessão.* Por instrução da etapa de inicialização confirmada pelo mantenedor (`DEC-008`), `.agent-control/` permanece sem commit até o início da execução do projeto, quando o versionamento incremental passa a ser obrigatório (commit sugerido: `docs: add operational memory structure`).

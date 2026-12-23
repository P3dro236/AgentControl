# Log de Atividades — Agent Control

Registro cronológico conciso de acontecimentos e marcos técnicos relevantes do projeto. **Não** transforme este arquivo em transcrição integral de conversas.

## 2026-12-23 — Documentação pública em inglês
- READMEs, `AGENTS.md`, `CONTRIBUTING.md`, o modelo de pull request e os documentos por tema de `docs/` passaram para o inglês, com imagens do aplicativo em inglês. ADRs, `testing/startup-audit.md`, o handoff arquivado e `.agent-control/` seguem em português.

## 2026-12-23 — Orquestração entre harnesses arquivada
- O mantenedor arquivou a ideia porque ela não se provou eficiente. O plano de execução saiu de `docs/`, e o aplicativo segue só observando.

## 2026-12-22 — Consumo da sessão e consumo total
- Em uma sessão real do Codex, um pedido simples mostrou 682 mil tokens de cache lido. O valor estava certo: quatro respostas releram cerca de 170 mil tokens de contexto cada. A tela é que não separava isso dos tokens novos.
- O consumo de um subagente reutilizado ia todo para o primeiro turno; agora segue cada pedido.

## 2026-12-22 — Consumo por agente e detecção de loops
- A ideia veio de um comentário no TabNews: ver tokens por subagente e onde a sessão andou em círculos.
- O consumo sai dos mesmos transcripts, que são relidos uma vez para preencher sessões antigas. O banco passa para `v6`.
- Edições seguidas do mesmo arquivo só contam como loop quando há uma falha não resolvida entre elas; sem isso, refinar um arquivo seria apontado.

## 2026-12-22 — Repositório preparado para contribuições
- Contexto inicial para agentes em `AGENTS.md` e guia para pessoas em `CONTRIBUTING.md`.
- `CURRENT_STATE.md` e `TODO.md` reescritos só com o que vale hoje; o detalhe das fases segue em `IMPLEMENTATION_HISTORY.md`.
- Handoff entre harnesses entrou no roadmap como Fase 9, ainda sem código.

## 2026-12-22 — Mensagens legíveis e autoria no nó do usuário
- `cleanAgentMessageText` extrai o texto digitado do envelope de projeto do Claude Code e apresenta respostas a perguntas do Codex sem JSON. A limpeza vale também na exibição, então cobre eventos já gravados.
- Títulos antigos gravados com a marcação são ignorados na leitura e derivados de novo do prompt.
- No nó do usuário, as abas passaram a ser `Do usuário` e `Do agente`; `Recebidas/Enviadas` continua nos nós de agentes. Os dados do Codex já tinham a direção correta.

## 2026-12-22 — Troca da pasta do projeto
- `projects:relocate` mantém id, histórico e integrações; as pastas anteriores ficam em `previous_root_paths_json` (migração `v5`), para que sessões e caminhos antigos continuem reconhecidos.
- Se a pasta já for de outro projeto, os dois podem ser unidos após confirmação. A união é recusada enquanto o outro tiver a integração do Antigravity, cujos hooks apontam para o id que deixaria de existir.
- Versões anteriores do aplicativo não abrem um banco já migrado para `v5`.

## 2026-12-22 — Lista de eventos por ferramenta
- No primeiro teste no Windows, a aba do Claude Code mostrava eventos do Antigravity: a lista pedia os 100 eventos mais antigos do projeto, sem filtrar por ferramenta.
- `events:query` aceita `harness` e `order`; `src/modules/monitoring/HarnessEventsSection.tsx` mostra os 100 eventos mais recentes da ferramenta selecionada.
- O projeto testado apontava para uma pasta que foi movida, por isso nenhuma sessão correspondia; o painel agora avisa quando a pasta registrada não existe.

## 2026-12-22 — Adaptadores Claude Code e Codex (Fase 8)
- Formatos confirmados com execuções reais do Claude Code 2.1.354 e do Codex 0.179.0 contra um servidor de modelo simulado; registros anonimizados viraram fixtures de teste.
- Criados a base `PassiveTranscriptAdapter`, os dois adaptadores, os canais IPC por harness, o seletor na interface e a captura ao vivo de várias integrações.
- Aplicativo aberto no Linux com sessões das duas ferramentas: autorização, captura automática e fluxograma com subagente conferidos.

## 2026-12-18 — Integração Fase 6 na `main` e Conclusão da Fase 7 (Histórico e métricas)
- `feat/phase-6-ai` integrada em `main` via fast-forward (`84ce1bc`, local, sem `push`); criada branch `feat/phase-7-history`.
- Documentado `ADR-0012` (histórico analítico, comparação de execuções, política de retenção indefinida com controles locais e estratégia de volume); implementados `history-analytics.ts`, `history-reports.ts`, `HistoryRepositoryPort`, casos de uso de histórico, `SqliteHistoryRepository` (`node:sqlite`, `schemaVersion = 3`, `json_valid`, subconsulta indexada por data, `25.000` eventos mais recentes, escape `LIKE`, tamanho SQLite e exclusão transacional sem órfãos), `event-row-mapper.ts`, `safe-export-writer.ts` (escrita atômica `.tmp` + `renameSync` para `.md`/`.json`), 7 canais IPC invoke (`history:*`, total 53 invoke + 1 push, `54` métodos no bridge), `HistoryWorkspacePanel` + seções extraídas, `HistoryIcon`, filtro rápido em `ProjectsRail`, aba `Histórico` e tag `Fase 7` (todos os 12 módulos arquiteturais ativos; zero novas dependências).
- Code Review independente em 2 rodadas: Rodada 1 (`REPROVADO`: `0` crítico, `1` alto, `5` médio, `6` baixo — todos corrigidos em `2f27f3b`); Rodada 2 emitiu **`APROVADO`** (`0` crítico, `0` alto, `0` médio, `2` baixo não bloqueantes registrados em `TODO.md`).
- Validações verdes: `lint` (144 arquivos, 0 erros/warnings), `typecheck`, `test` (27 arquivos, 128/128, incluindo volume 12.300 eventos / 60 sessões e autoconsistência em `.agent-control/` com 0 divergências), `build` e smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`).

## 2026-12-18 — Integração Fase 5 na `main` e Conclusão da Fase 6 (IA)
- `feat/phase-5-skills` integrada em `main` via fast-forward (`e7806af`, local, sem `push`); criada branch `feat/phase-6-ai`.
- Documentado `ADR-0011` (gateway HTTPS no processo principal via `fetch` nativo, allowlist fixa, `store: false`, transparência de escopo e questionário adaptativo); implementados `src/core/domain/ai.ts`, `AiGatewayPort`, `HttpAiGateway` (`google-gemini` `v1/interactions`, `openai` e `anthropic`, `redirect: 'error'`, `1 MB`, `60 s`, `AbortController`, proteção anti-TOCTOU `AI_CONFIG_CHANGED`, `redactSecret`, `listRemoteModels` cacheado), 7 canais IPC invoke (`ai:*`, total 46 invoke + 1 push, `47` métodos no bridge, `confirmed === true` nas 4 chamadas externas e `safeAiLogger`), `AiScopeDisclosureCard`, `AiAssistedEditBar`, `AiSettingsSection`, `AiCreateSkillPanel` e `SparklesIcon`, além dos 2 ajustes `BAIXO` da Fase 5 (zero novas dependências, `schemaVersion = 3`).
- Code Review independente em 2 rodadas: Rodada 1 (`APROVADO COM RESSALVAS`: `0` crítico, `0` alto, `5` médio, `4` baixo — todos corrigidos em `9318831`); Rodada 2 emitiu **`APROVADO`** (`0` crítico, `0` alto, `0` médio, `0` baixo).
- Validações verdes: `lint` (131 arquivos, 0 erros/warnings), `typecheck`, `test` (25 arquivos, 120/120, incluindo autoconsistência em `.agent-control/` com 0 divergências), `build` e smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`).

## 2026-12-18 — Integração Fase 4 na `main` e Conclusão da Fase 5 (Skills)
- `feat/phase-4-memory` integrada em `main` via fast-forward (`b861457`, local, sem `push`); criada branch `feat/phase-5-skills`.
- Documentado `ADR-0010` (caminhos `<dataDir>/skills/global/` e `<project.rootPath>/.agents/skills/`, terminal real via `shell: true` e Credential Store `safeStorage` write-only); implementados domínio de skills/credenciais, `MarkdownSkillsStore`, `SkillsTerminalRunner`, `SafeStorageCredentialStore`, 17 canais IPC invoke + 1 push (`skills:terminal:event`, total 39 invoke + 1 push), compartilhamento de `MarkdownEditorPane`, `SkillsWorkspacePanel`, `SkillsTerminalPanel` e `CredentialsSection` (zero novas dependências, `schemaVersion = 3`).
- Code Review independente em 2 rodadas: Rodada 1 (`REPROVADO`: 2 `ALTO`, 8 `MÉDIO`, 9 `BAIXO` — todos corrigidos em `c8b0105`, incluindo mudança para `spawn(..., { shell: true })` para eliminar race do PowerShell CLR e suportar `@scope/pkg`); Rodada 2 emitiu **`APROVADO`** (`0` crítico, `0` alto, `0` médio, `2` baixo não bloqueantes registrados em `TODO.md`).
- Validações verdes: `lint` (122 arquivos, 0 erros/warnings), `typecheck`, `test` (23 arquivos, 104/104, incluindo autoconsistência em `.agent-control/` com 0 divergências), `build` e smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`).

## 2026-12-18 — Integração Fase 3 na `main` e Conclusão da Fase 4 (Memória)
- `feat/phase-3-flowchart` integrada em `main` via fast-forward (`0b9af23`, local, sem `push`); criada branch `feat/phase-4-memory`.
- Documentado `ADR-0009` (caminhos `<dataDir>/memory/`, template 7 mínimos + 4 complementares, editor Visual/Raw seguro e consistência somente leitura); implementados `context-memory.ts`, `UpdateProjectMemoryLocationUseCase`, `markdown-parser.ts`, `MarkdownMemoryStore` (`O_NOFOLLOW`, `StringDecoder` 4 KB, `too_large`, `createOnly`, sem inventar `.md`), 6 canais IPC (`context:*`, total 22), `MarkdownRenderer`, `MarkdownEditorPane` e `MemoryWorkspacePanel` (zero novas dependências, `schemaVersion = 3`).
- Code Review independente em 2 rodadas: Rodada 1 (`REPROVADO`: 3 `ALTO`, 6 `MÉDIO`, 4 `BAIXO` — todos corrigidos em `853ef92`); Rodada 2 emitiu **`APROVADO`** (`0` crítico, `0` alto, `0` médio, `2` baixo não bloqueantes registrados em `TODO.md`).
- Validações verdes: `lint` (107 arquivos, 0 erros/warnings), `typecheck`, `test` (19 arquivos, 84/84, incluindo autoconsistência em `.agent-control/` com 0 divergências), `build` e smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`).

## 2026-12-18 — Integração Fase 2 na `main` e Conclusão da Fase 3 (Fluxograma)
- `feat/phase-2-antigravity` integrada em `main` via fast-forward (`e6216c8`, local, sem `push`); criada branch `feat/phase-3-flowchart`.
- Documentados `ADR-0007` (canvas SVG/React sem dependências + 3 layouts) e `ADR-0008` (árvore sob demanda + diffs honestos via Git `HEAD`); implementados `projectSessionGraph`, `computeUnifiedTextDiff`, `GetSessionGraphUseCase`, `SqlitePreferencesRepository`, `project-files-inspector.ts`, 5 canais IPC (total 16), `SessionGraphCanvas`, `GraphInspectorPanel`, `ProjectFilesPanel`, sessões selecionáveis e barra de status técnica (zero novas dependências).
- Code Review independente em 3 rodadas: Rodada 1 (`REPROVADO`: 2 `ALTO`, 8 `MÉDIO`, 4 `BAIXO` corrigidos em `e5012a1`); Rodada 2 (`REPROVADO`: 1 `ALTO` `truncated` compartilhado + 1 `BAIXO` corrigidos em `929b16c`); Rodada 3 emitiu **`APROVADO`** (`0` crítico, `0` alto, `0` médio, `0` baixo).
- Validações verdes: `lint` (98 arquivos, 0 erros/warnings), `typecheck`, `test` (16 arquivos, 69/69), `build` e smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`).

## 2026-12-18 — Integração Fase 1 na `main` e Conclusão da Fase 2 (Antigravity)
- `feat/phase-1-event-core` integrada em `main` via fast-forward (`3f52f34`, local, sem `push`); criada branch `feat/phase-2-antigravity`.
- Documentado `ADR-0006` (modelo híbrido Lifecycle Hooks `.agents/hooks.json` + leitura incremental de `transcript.jsonl`), implementados contratos de integração, migração `0003_project_integrations`, adaptador `AntigravityAdapter`, `registerAuthorizedHandler` + 5 canais IPC `integrations:antigravity:*`, painel `AntigravityPanel` (`unslop`) e 3 fixtures reais anonimizadas (zero novas dependências).
- Endurecimento proativo de segurança commitado em `5e82166` (restrição de `transcriptPath` aos diretórios `brain/` e bloqueio de symlinks quebrados).
- Code Review independente em 2 rodadas: Rodada 1 apontou 3 `ALTO`, 6 `MÉDIO` e 4 `BAIXO` (todos corrigidos em `2db5454`, incluindo deduplicação híbrida `tool.*`, reconstrução de `pendingTools` pós-restart e correção de `busy` travado em `AntigravityPanel`); Rodada 2 emitiu veredito **`APROVADO`** (`0` crítico, `0` alto, `0` médio, `1` baixo não bloqueante).
- Validações verdes: `lint` (85 arquivos, 0 erros), `typecheck`, `test` (12 arquivos, 54/54), `build` e smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=3`).

## 2026-12-18 — Integração Fase 0 na `main` e Conclusão da Fase 1 (Core de Eventos)
- `feat/phase-0-foundation` integrada em `main` via fast-forward (`3515e78`, local, sem `push`); criada branch `feat/phase-1-event-core`.
- Implementados contrato canônico `CanonicalEvent`, validação runtime, filtro de privacidade, deduplicação determinística, migração SQLite `0002_event_core`, ingestor JSONL incremental por cursor, `LocalFileObserver`, `WatcherCoordinator`, 6 canais IPC e UI de consulta de eventos persistidos (zero novas dependências).
- Code Review independente em 2 rodadas: Rodada 1 apontou 4 `ALTO`, 7 `MÉDIO` e 4 `BAIXO` (corrigidos em `11edce6`); Rodada 2 emitiu `APROVADO COM RESSALVAS` (`0` crítico, `0` alto, `1` médio corrigido em seguida, `2` baixo não bloqueantes).
- Validações verdes: `lint` (0 erros/warnings), `typecheck`, `test` (11 arquivos, 42/42), `build` e smoke test Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=2`).

## 2026-12-18 — Conclusão da Fase 0 (Fundação)
- Commitada `.agent-control/` em `main` (`2b24d64`) e criada branch `feat/phase-0-foundation`.
- Prova técnica local confirmou Node `v24.22.3` com `node:sqlite` nativo e ausência de Rust/`cl`; registrados `ADR-0004` (Electron + `electron-vite` + IPC seguro) e `ADR-0005` (SQLite `node:sqlite`).
- Implementados scaffold, persistência SQLite com migrações versionadas (`0001_initial_foundation`), processo Electron isolado (`sandbox: true`, CSP em produção e dev) e shell React de monitoramento (`unslop`).
- Code Review independente executado em 2 rodadas: Rodada 1 identificou 2 `ALTO`, 7 `MÉDIO` e 4 `BAIXO` (todos corrigidos em `141ad39`); Rodada 2 emitiu veredito `APROVADO` (`0` crítico, `0` alto, `0` médio, `1` baixo não bloqueante).
- Validações verdes: `lint` (51 arquivos), `typecheck`, `test` (7 arquivos, 27/27), `build` e smoke test real Electron (`AGENT_CONTROL_SMOKE_OK schemaVersion=1`).

## 2026-12-18 — Inicialização da Memória Operacional
- Lidos integralmente os 19 arquivos Markdown do repositório (`README.md` + 18 documentos em `docs/`).
- Inspecionado estado do repositório Git: branch `main` em `6841d61` (sincronizada com `origin/main`, 20 commits iniciais apenas de documentação), sem código-fonte, dependências, scripts ou testes (`Pré-Fase 0`).
- Criada a estrutura `.agent-control/` com 11 arquivos de memória operacional.
- Consolidadas decisões confirmadas (`DEC-001` a `DEC-008`, cobrindo ADRs 0001–0003, diretrizes de produto/privacidade/UI e política de versionamento).
- Mapeadas 6 tensões/lacunas documentais e as decisões técnicas pendentes de prova técnica para a **Fase 0 — Fundação**.
- Confirmado pelo mantenedor que nenhum commit é realizado nesta sessão inicial; o módulo de commits incrementais foi registrado como obrigatório em [AGENT_INSTRUCTIONS.md](../AGENT_INSTRUCTIONS.md) a partir do início da execução do projeto.

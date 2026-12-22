# Arquitetura — Agent Control

Resumo consolidado de [docs/architecture/overview.md](../docs/architecture/overview.md), [docs/architecture/event-model.md](../docs/architecture/event-model.md), [docs/architecture/operational-context.md](../docs/architecture/operational-context.md), [docs/integrations/adapters.md](../docs/integrations/adapters.md), [docs/integrations/antigravity.md](../docs/integrations/antigravity.md), [docs/data/local-persistence.md](../docs/data/local-persistence.md) e ADRs [0001](../docs/decisions/ADR-0001-initial-architecture.md), [0002](../docs/decisions/ADR-0002-markdown-memory.md) e [0003](../docs/decisions/ADR-0003-harness-observability.md).

## Arquitetura Definida

**Monólito modular local.** UI, core de domínio/eventos, adaptadores e infraestrutura local pertencem a um único aplicativo desktop, sem microsserviços nem backend hospedado.

### Estrutura de Diretórios

```text
src/
  main/
  preload/
  app/
  modules/{projects,monitoring,graph,history,files,context,skills,settings}/
  core/{domain,events,ports,use-cases}/
  adapters/{harness/{antigravity,claude-code,codex},ai}/
  infrastructure/{filesystem,persistence,process,credentials}/
  shared/{components,ipc,types,utils}/
tests/
  node/
  ui/
docs/
```

## Stack Tecnológica

| Camada | Estado | Definição |
|---|---|---|
| UI e linguagem | **Confirmada** | React + TypeScript (Angular substituído conforme ADR-0001) |
| Gerenciamento de pacotes / scripts | **Confirmada** | `npm` (`dev`, `typecheck`, `lint`, `format`, `test`, `build`, `dist`) |
| Memória operacional e skills | **Confirmada** | Arquivos Markdown locais (ADR-0002) |
| Armazenamento de segredos | **Confirmada** | Credential Store nativo do sistema operacional |
| Runtime desktop multiplataforma | **Confirmada** | Electron `^45` + `electron-vite` `^6` (Vite `^8`), IPC tipado via `contextBridge` ([ADR-0004](../docs/decisions/ADR-0004-desktop-runtime-and-ipc.md)) |
| Bundler, linter, formatador e test runner | **Confirmada** | Vite / `electron-vite`, Biome `^2.6`, Vitest `^5.1` + Testing Library |
| Banco local (eventos e índices) | **Confirmada** | SQLite nativo via `node:sqlite` (`DatabaseSync`, `WAL`, migrações SHA-256 — [ADR-0005](../docs/decisions/ADR-0005-local-sqlite-persistence.md)) |
| Biblioteca de grafo e layouts | **Confirmada** | Canvas SVG + React sem dependências externas + 2 layouts determinísticos (`hierarchy`, `radial` — [ADR-0007](../docs/decisions/ADR-0007-graph-engine-and-layouts.md)) |

## Módulos Previstos e Responsabilidades

| Módulo | Responsabilidade |
|---|---|
| **Projects** | Registro, descoberta e configuração por projeto |
| **Integration Manager** | Instalação/configuração autorizada de adaptadores, backup e diagnóstico *(ativo — F2)* |
| **Ingestion** | Leitura incremental de fontes locais com controle de cursor *(ativo — F1)* |
| **Adapters** | Tradução de formatos específicos de cada harness para eventos canônicos *(ativo — Antigravity, Claude Code e Codex)* |
| **Event Core** | Validação runtime, correlação, deduplicação e roteamento |
| **File Observer** | Observação de mudanças no filesystem independentemente do harness |
| **Session Graph** | Projeção de eventos canônicos em nós e arestas *(ativo — F3, `projectSessionGraph`)* |
| **History/Analytics** | Consulta histórica, métricas (duração, falhas, ferramentas), comparação e relatórios *(ativo — F7, `SqliteHistoryRepository`)* |
| **Context Manager** | Estrutura Markdown, onboarding e verificação de consistência *(ativo — F4, `MarkdownMemoryStore`)* |
| **Skills Manager** | Biblioteca global/projeto, editor visual/Raw e terminal real *(ativo — F5, `MarkdownSkillsStore` + `SkillsTerminalRunner`)* |
| **AI Gateway** | Comunicação opcional com provedores externos de IA *(ativo — F6, `HttpAiGateway`)* |
| **Persistence** | Armazenamento transacional local de índices, sessões e eventos |

## Comunicação entre Componentes e Fluxo de Dados

```text
Harness (log estruturado) ──▶ Adaptador ──┐
                                          ├──▶ Normalizador ──▶ Event Core ──▶ Persistência Local ──▶ React UI
Sistema de arquivos ──▶ File Watcher ─────┘
```

### Regras Arquiteturais Obrigatórias
- Adaptadores **não** importam UI.
- UI **não** lê logs diretamente.
- Persistência grava eventos **antes** da atualização visual; cursor só avança após gravação confirmada.
- Serviços locais restringem acesso apenas aos caminhos necessários.
- Falha de adaptador não pode corromper o histórico.
- A UI só fala com o processo local pelos canais tipados de `src/shared/ipc/channels.ts` ([ADR-0004](../docs/decisions/ADR-0004-desktop-runtime-and-ipc.md)).
- Logs e conteúdos de agentes são dados não confiáveis (nunca instruções executáveis pelo Agent Control).

## Integrações com Harnesses

Contrato `HarnessAdapterPort`, em `src/core/ports/adapter-port.ts` ([docs/integrations/adapters.md](../docs/integrations/adapters.md)):

- `detect()` e `inspectCapabilities()`
- `previewConfiguration(options)` e `applyConfiguration(options)`
- `syncProject(project)`
- `uninstall(project)`
- `handleProjectRelocated?(project)`

**Ordem e regras:**
- **Antigravity** é a primeira integração (**implementada na Fase 2**, [ADR-0006](../docs/decisions/ADR-0006-antigravity-integration.md)); **Claude Code** e **Codex** são lidos de forma passiva pelos transcripts locais (**implementados na Fase 8**, [ADR-0013](../docs/decisions/ADR-0013-passive-claude-code-and-codex-capture.md)), sobre a base comum `src/adapters/harness/transcript/`.
- Declarar explicitamente capacidades suportadas vs. indisponíveis; nunca simular.
- Mostrar alterações (incluindo remoção da regra diagnóstica), preservar backup `.bak` original e exigir autorização explícita (`authorized === true`) antes de modificar arquivos do harness; nunca alterar permissões ou políticas do harness.
- Perfis de detalhe ativos para o Antigravity: `Essencial` (0 tokens extras), `Detalhado` (0 tokens extras) e `Diagnóstico` (aviso explícito de possível aumento de tokens ao ativar a regra opcional `.agents/rules/agent-control-observability.md`).
- Canais IPC ativos da Fase 2 (`registerAuthorizedHandler` em `src/main/ipc-handlers.ts`): `integrations:antigravity:status`, `integrations:antigravity:preview`, `integrations:antigravity:configure`, `integrations:antigravity:sync`, `integrations:antigravity:uninstall`.
- Canais IPC ativos da Fase 3 (total de 16 canais seguros): `sessions:get-graph`, `preferences:get-graph-layout`, `preferences:set-graph-layout`, `files:list-tree`, `files:get-diff`.
- Canais IPC ativos da Fase 4 (total de 22 canais seguros): `context:get-status`, `context:set-location`, `context:init-structure`, `context:read-file`, `context:write-file`, `context:validate-consistency`.
- Canais IPC ativos da Fase 5 (total de 39 invoke + 1 push): `skills:{list,read,create,write,duplicate,delete,transfer,import,export}`, `skills:terminal:{run,write-stdin,cancel,get-state}` (+ push `skills:terminal:event`), `credentials:{status,list,set,delete}` (write-only, sem `credentials:get`).
- Canais IPC ativos da Fase 6 (total de 46 invoke + 1 push): `ai:{get-config,set-config,list-models,generate-skill-questions,generate-skill-markdown,edit-markdown,cancel}` (4 chamadas externas exigindo `confirmed === true`, allowlist fixa HTTPS no `main`, `store: false`, `safeAiLogger`).
- Canais IPC ativos da Fase 7 (total de 53 invoke + 1 push): `history:{get-overview,compare-sessions,search-events,get-storage-info,export-report,export-project-json,delete-session}` (`delete-session` exige `confirmed === true`; `export-*` usa diálogos nativos no `main` e escrita atômica `.tmp` + `renameSync`).
- Desde então entraram canais de tema, idioma, troca de pasta do projeto e integrações do Claude Code e do Codex. Entraram também `usage:get-settings`, `usage:save-settings` e `usage:get-overview`. Total atual: 71 invoke + 1 push. Os totais das linhas acima são os de cada fase.

## Modelo Canônico de Eventos (Conceitual)

Contrato em [docs/architecture/event-model.md](../docs/architecture/event-model.md) — **validar contra logs reais antes de congelar a API interna**.

- **Envelope `CanonicalEvent`:** `id`, `schemaVersion: 1`, `source` (`harness`, `adapterVersion`, `originalEventType?`, `sourcePath?`), `projectId`, `sessionId?`, `occurredAt`, `receivedAt`, `sequence?`, `correlationId?`, `causationId?`, `actor?` (`agent | subagent | tool | user | system | unknown`), `type`, `data`, `fidelity`.
- **Categorias de eventos:** sessão (`started`, `updated`, `completed`, `failed`), agente (`started`, `delegated`, `message.sent`, `message.received`, `completed`, `failed`), ferramenta (`started`, `completed`, `failed`), arquivo (`created`, `modified`, `deleted`, `renamed`), fase (`changed`) e diagnóstico.
- **Payloads conceituais:** `AgentMessage`, `ToolInvocation`, `FileChange`.
- **Fidelidade:** `native` (emitido pelo harness/filesystem), `derived` (transformação determinística), `inferred` (hipótese — UI deve rotular).
- **Deduplicação e ordenação:** preferir ID nativo; sem ID, usar chave determinística com fonte, sessão, sequência e hash do payload (nunca timestamp isolado). Persistir eventos fora de ordem preservando `occurredAt` e `receivedAt`.
- **Privacidade:** ocultação de argumentos/resultados aplicada **antes** da persistência quando configurada. O consumo de tokens é gravado à parte, em `usage_records`; o custo é calculado na leitura ([ADR-0015](../docs/decisions/ADR-0015-token-usage-and-loop-detection.md)).

## Persistência Local

| Dado | Armazenamento |
|---|---|
| Projetos e preferências | Índice local |
| Sessões e eventos | SQLite (`node:sqlite`, migrações `0001`–`0006`: `projects`, `sessions`, `events`, `ingestion_cursors`, `project_integrations`, `usage_records`) |
| Mensagens | Local, conforme verbosidade e filtros |
| Mudanças de arquivo | Metadados e hashes (evitar cópias indiscriminadas) |
| Contexto e skills | Arquivos Markdown |
| Chaves de API | Credential Store nativo do SO (preferências guardam só referência) |

- Retenção indefinida por padrão; expor tamanho, exportação/backup local e exclusão explícita (sem remoção automática).
- Escritas transacionais, migrações versionadas e recuperação após interrupção.
- Diffs exigem versões anterior e atual confiáveis; se ausentes, informar indisponibilidade sem reconstruir conteúdo inexistente.

## Decisões Técnicas Ainda Pendentes

Conforme [docs/product/pending.md](../docs/product/pending.md) e auditoria documental:

1. ~~Runtime desktop, comunicação IPC segura e empacotamento multiplataforma.~~ *(Resolvido: ADR-0004)*
2. ~~Bundler, linter, formatador e framework de testes.~~ *(Resolvido: Vite, Biome, Vitest)*
3. ~~Tecnologia do banco local para eventos e índices.~~ *(Resolvido: ADR-0005)*
4. ~~Biblioteca de grafo e algoritmos de layout.~~ *(Resolvido: ADR-0007)*
5. ~~Formato e mecanismo real de log/configuração do Antigravity.~~ *(Resolvido: ADR-0006)*
6. ~~Mecanismo para detecção de sessões em andamento (e marcação de observação tardia).~~ *(Resolvido para Antigravity: `discoverProjectTranscripts` + `observedLate`)*
7. Correlação de delegação quando faltarem IDs nativos.
8. ~~Política técnica de compactação/limite de histórico mantendo retenção indefinida por padrão.~~ *(Resolvido: ADR-0012 — retenção indefinida por padrão, exposição de tamanho SQLite, exportação local atômica `.md`/`.json`, exclusão explícita com `confirmed === true` e varredura analítica limitada aos 25.000 eventos mais recentes com aviso de truncamento)*
9. ~~Estratégia de diff (incluindo origem da versão anterior sem cópias indiscriminadas, binários, arquivos grandes e removidos).~~ *(Resolvido: ADR-0008)*
10. Mecanismo exato de captura com UI fechada (processo em segundo plano/bandeja vs. retomada incremental por cursor após reabertura).
11. ~~Lista e atualização de modelos padrão por provedor de IA.~~ *(Resolvido: catálogo base curado + ID manual + `ai:list-models` confirmado sob demanda com cache em `app_preferences` — ADR-0011)*
12. ~~Caminhos padrão da pasta central de memória e skills globais em Windows e Linux.~~ *(Resolvido: `<dataDir>/memory/` em ADR-0009; `<dataDir>/skills/global/` e `<project.rootPath>/.agents/skills/` em ADR-0010).*

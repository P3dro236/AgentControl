# Decisões Confirmadas — Agent Control

Este documento registra **apenas** decisões de arquitetura, produto e processo explicitamente confirmadas na documentação oficial ou pelo mantenedor do projeto. Hipóteses e escolhas dependentes de prova técnica permanecem em [TODO.md](TODO.md) e [docs/product/pending.md](../docs/product/pending.md).

## DEC-001 — Arquitetura Inicial e Stack Base
- **Status:** Aceita
- **Decisão:** Monólito modular local usando **React + TypeScript** (substituindo Angular), com suporte a **Windows e Linux** desde o início, sem backend remoto, sem microsserviços e sem Docker como requisito inicial.
- **Justificativa:** O produto integra fontes locais, observa arquivos, mantém histórico e fornece UI desktop, sem necessidade de infraestrutura remota ou serviços independentes.
- **Consequências:** Menor complexidade operacional; exige respeito rigoroso às fronteiras entre módulos. Runtime desktop e banco local permanecem pendentes de prova técnica.
- **Referências:** [ADR-0001](../docs/decisions/ADR-0001-initial-architecture.md), [docs/architecture/overview.md](../docs/architecture/overview.md), [docs/operations/development-and-build.md](../docs/operations/development-and-build.md).

## DEC-002 — Memória Operacional e Skills em Markdown
- **Status:** Aceita
- **Decisão:** Contexto operacional e skills serão armazenados como arquivos Markdown locais. O usuário escolhe manter a memória do projeto dentro do repositório (`.agent-control/`) ou em pasta central. O Agent Control cria a estrutura de diretórios; o harness analisa o projeto e cria/atualiza o conteúdo mediante confirmação.
- **Justificativa:** Portabilidade entre harnesses, legibilidade humana, facilidade de versionamento com o código e preservação entre sessões.
- **Consequências:** O editor deve preservar o Markdown bruto (Raw); a responsabilidade pelo conteúdo técnico do projeto é do harness/agente sob confirmação do usuário.
- **Referências:** [ADR-0002](../docs/decisions/ADR-0002-markdown-memory.md), [docs/architecture/operational-context.md](../docs/architecture/operational-context.md), [docs/interface/skills-and-editor.md](../docs/interface/skills-and-editor.md).

## DEC-003 — Observabilidade via Harness e Fidelidade de Eventos
- **Status:** Princípio aceito (mecanismo técnico pendente por integração)
- **Decisão:** Capturar execuções via logs estruturados configurados no próprio harness mediante autorização explícita (com backup quando aplicável), complementados por file watcher independente. Todos os eventos são classificados como `native`, `derived` ou `inferred`.
- **Justificativa:** Permitir acompanhar delegações, mensagens, ferramentas e fases sem controlar o harness nem inventar relações.
- **Consequências:** Capacidades variam por harness; níveis maiores de verbosidade podem aumentar o consumo de tokens no harness; eventos ausentes devem ser exibidos como indisponíveis, nunca simulados.
- **Referências:** [ADR-0003](../docs/decisions/ADR-0003-harness-observability.md), [docs/architecture/event-model.md](../docs/architecture/event-model.md), [docs/integrations/adapters.md](../docs/integrations/adapters.md).

## DEC-004 — Ordem de Integrações e Prioridade de Engenharia
- **Status:** Aceita
- **Decisão:** **Antigravity** é a primeira integração real (Fase 2); **Claude Code** e **Codex** ficam para a fase de expansão (Fase 8). O funcionamento real e a integridade da captura têm prioridade estrita sobre o acabamento visual final.
- **Justificativa:** Validar o núcleo de observabilidade em um harness real antes de multiplicar adaptadores ou investir em polimento estético.
- **Referências:** [docs/product/vision-and-requirements.md](../docs/product/vision-and-requirements.md), [docs/product/roadmap.md](../docs/product/roadmap.md), [docs/product/pending.md](../docs/product/pending.md).

## DEC-005 — Privacidade Local-First e Fronteiras de Segurança
- **Status:** Aceita
- **Decisão:** Monitoramento 100% offline, sem conta, telemetria ou sincronização remota. A única saída externa opcional é a chamada a APIs de IA configuradas pelo usuário, com chave no Credential Store nativo do SO, exibição prévia de provedor/modelo/escopo e opção de cancelar. O Agent Control não inicia sessões, não altera permissões do harness e trata logs de agentes como dados não confiáveis.
- **Justificativa:** Proteger o código e a privacidade do desenvolvedor e evitar conflito ou enfraquecimento do modelo de segurança dos harnesses.
- **Referências:** [docs/security/privacy.md](../docs/security/privacy.md), [docs/product/vision-and-requirements.md](../docs/product/vision-and-requirements.md).

## DEC-006 — Persistência Transacional e Retenção Indefinida
- **Status:** Aceita
- **Decisão:** Retenção indefinida do histórico local por padrão, sem remoção automática silenciosa (expondo tamanho, exportação/backup e exclusão explícita). A persistência de eventos ocorre de forma transacional **antes** da atualização da UI.
- **Justificativa:** Garantir confiabilidade e recuperabilidade do histórico de execuções após interrupções.
- **Referências:** [docs/data/local-persistence.md](../docs/data/local-persistence.md), [docs/architecture/overview.md](../docs/architecture/overview.md).

## DEC-007 — Direção Visual Base
- **Status:** Aceita (tokens detalhados pendentes)
- **Decisão:** Interface desktop dark técnica e minimalista, centrada no fluxograma de execução (não dashboard genérico), com paleta base confirmada (`#0E0F0E`, `#ECECE7`, `#D96B43`, `#161816`, `#868A83`), sem gradientes/glows genéricos de IA, suporte a múltiplos layouts selecionáveis e respeito a `prefers-reduced-motion`.
- **Referências:** [docs/interface/experience-and-visualization.md](../docs/interface/experience-and-visualization.md), [design/DESIGN_SYSTEM.md](design/DESIGN_SYSTEM.md), [design/UI_UX.md](design/UI_UX.md).

## DEC-008 — Política de Versionamento Git Incremental
- **Status:** Aceita (confirmada pelo mantenedor em 2026-12-18)
- **Decisão:** Na primeira sessão (exclusiva de inicialização da memória operacional), não realizar commits ou pushes. A partir do início da execução/desenvolvimento do projeto (Fase 0 em diante), o **versionamento incremental com commits locais** em Conventional Commits a cada unidade lógica concluída (sem `push` automático) é obrigatório em todas as sessões.
- **Justificativa:** Resolver a instrução da etapa de bootstrap sem mutar o histórico antes do início da execução, garantindo histórico granular, limpo e rastreável durante todo o desenvolvimento.
- **Referências:** [AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md).

## DEC-009 — Runtime Desktop Electron + `electron-vite` e IPC Seguro
- **Status:** Aceita (confirmada pelo mantenedor em 2026-12-18 após prova técnica)
- **Decisão:** Adotar Electron (`^45.8.2`) + `electron-vite` (`^6.0.0` / Vite `^8`) com IPC tipado via `contextBridge` (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`), preload empacotado em CommonJS (`.cjs`), validação estrita do `file://` exato do renderer + frame principal, bloqueio de navegação externa e CSP restritiva (meta tag em produção e header `onHeadersReceived` em dev).
- **Justificativa:** Atende Windows e Linux mantendo o monólito modular 100% em TypeScript e cumprindo `git clone -> npm install -> npm run build` sem exigir toolchain Rust (`rustc`/`cargo`) ou compilador C++ local.
- **Referências:** [ADR-0004](../docs/decisions/ADR-0004-desktop-runtime-and-ipc.md).

## DEC-010 — Persistência Local em SQLite Nativo (`node:sqlite`)
- **Status:** Aceita (confirmada pelo mantenedor em 2026-12-18 após prova técnica)
- **Decisão:** Adotar SQLite local via módulo nativo `node:sqlite` (`DatabaseSync`, sempre importado com prefixo `node:`), com `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, transações `BEGIN IMMEDIATE` e migrações SQL versionadas validadas por checksum SHA-256 (normalizando `CRLF` → `LF`), encapsuladas por `PersistencePort` em `src/core/ports/`.
- **Justificativa:** Evita compilação de addons C++ (`node-gyp`) e incompatibilidades de ABI do Electron em máquinas sem compilador C++, mantendo desacoplamento total do domínio (`src/core`).
- **Referências:** [ADR-0005](../docs/decisions/ADR-0005-local-sqlite-persistence.md), [docs/data/local-persistence.md](../docs/data/local-persistence.md).

## DEC-011 — Mecanismo de Integração Híbrida com o Antigravity
- **Status:** Aceita (implementada e validada na Fase 2 em 2026-12-18)
- **Decisão:** Integrar o Antigravity por meio de modelo híbrido baseado em arquivos: (1) **Lifecycle Hooks** (`.agents/hooks.json`, chave `agent-control-observer`, fail-open, retornando `{}` e `{"decision":"allow"}` no `Stop`) com script coletor Node gravando em `<dataDir>/streams/<projectId>/antigravity-hooks.jsonl`; e (2) **leitura incremental passiva** de `transcript.jsonl` sob `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversationId>/.system_generated/logs/`. No modo híbrido, hooks têm autoridade para `tool.*` (evitando duplicação), enquanto transcripts enriquecem mensagens, delegações, fases e arquivos; métricas de tokens (`input_tokens`, `cache_read_tokens`, `output_tokens`) são descartadas.
- **Justificativa:** O `ConversationService` HTTP exige credenciais efêmeras (`ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN`) indisponíveis fora do shell ativo do turno. O modelo em arquivo funciona sem a UI aberta, sem tokens extras nos perfis `Essencial`/`Detalhado`, e sem alterar permissões do harness. A regra opcional de `Diagnóstico` (`.agents/rules/agent-control-observability.md`) exige aviso explícito por compartilhar o orçamento de 20.000 tokens de regras.
- **Referências:** [ADR-0006](../docs/decisions/ADR-0006-antigravity-integration.md), [docs/integrations/antigravity.md](../docs/integrations/antigravity.md).

## DEC-012 — Motor de Grafo SVG/React Sem Dependências e 3 Layouts
- **Status:** Aceita (implementada e validada na Fase 3 em 2026-12-18)
- **Decisão:** Adotar canvas híbrido SVG + React sem dependências externas, com projeção pura `projectSessionGraph` (`src/core/domain/session-graph.ts`) e algoritmos determinísticos de layout (`src/modules/graph/graph-layouts.ts`) oferecendo `hierarchy` (Hierárquico · Delegação) e `radial` (Radial · Hub de Ferramentas) sobre o mesmo `SessionGraphModel`. A escolha é persistida na tabela existente `app_preferences` (`key = 'graph.layout'`, mantendo `schemaVersion = 3`).
- **Justificativa:** Zero novas dependências em `package.json`, geometria 100% determinística e testável, acessibilidade nativa via SVG (`<title>`, `<g role="button">`, papel implícito `graphics-document`), separação geométrica de pares bidirecionais (`22px`) e aderência total à paleta mineral e `prefers-reduced-motion`.
- **Referências:** [ADR-0007](../docs/decisions/ADR-0007-graph-engine-and-layouts.md), [docs/interface/experience-and-visualization.md](../docs/interface/experience-and-visualization.md).

## DEC-013 — Árvore de Arquivos Sob Demanda e Diffs Honestos via Git `HEAD`
- **Status:** Aceita (implementada e validada na Fase 3 em 2026-12-18)
- **Decisão:** Servir a árvore de arquivos sob demanda (`MAX_TREE_DEPTH = 6`, `MAX_TREE_ENTRIES = 1500`, flags independentes `entriesTruncated`/`depthTruncated`, ignorando symlinks e pastas pesadas) e calcular diffs textuais exclusivamente contra `HEAD` do Git local via `execFileSync` (`shell: false`, `--show-toplevel` para monorepos, verificação de tipo `blob`, limite `256 KB`, detecção de binário por byte nulo, suporte a remoção rastreada e indisponibilidade explícita sem Git/`HEAD`).
- **Justificativa:** Atende ao requisito de não fazer cópias indiscriminadas de arquivos e nunca reconstruir ou inventar versões anteriores ausentes.
- **Referências:** [ADR-0008](../docs/decisions/ADR-0008-file-tree-and-diffs.md), [docs/data/local-persistence.md](../docs/data/local-persistence.md).

## DEC-014 — Memória Operacional, Editor Markdown Visual/Raw e Consistência (Fase 4)
- **Status:** Aceita (implementada e validada na Fase 4 em 2026-12-18)
- **Decisão:** Padronizar caminhos em `<dataDir>/memory/` (`global/` e `projects/<projectId>/`) além do modo local `<project.rootPath>/.agent-control/`; alinhar o template de projeto em **7 arquivos mínimos obrigatórios** (`README.md`, `PROJECT_CONTEXT.md`, `ARCHITECTURE.md`, `CURRENT_STATE.md`, `DECISIONS.md`, `TODO.md`, `logs/activity.md`) + **4 complementares** (`AGENT_INSTRUCTIONS.md`, `IMPLEMENTATION_HISTORY.md`, `design/DESIGN_SYSTEM.md`, `design/UI_UX.md`); criar apenas diretórios em `context:init-structure` sem inventar `.md`; adotar editor Visual/Raw seguro em TypeScript/React sem `dangerouslySetInnerHTML` (arquivos existentes abrem em Visual, arquivos novos vazios em Raw, `Raw` no menu `⋯`, `Copiar` sempre retorna Markdown bruto, `Desfazer`/`Refazer` até 100 estados, limite `512 KB`, `O_NOFOLLOW`, `sanitizeHref` com allowlist e bloqueio de controles ASCII/protocol-relative); e manter a validação de consistência estritamente somente leitura em 4 categorias (`broken_path`, `divergent_command`, `dependency_mismatch`, `code_incompatibility`).
- **Justificativa:** Zero novas dependências, reutilização direta do editor na Fase 5 (Skills), nenhuma migração SQL adicional (`schemaVersion` permanece `3`) e proteção contra XSS e symlinks/TOCTOU.
- **Referências:** [ADR-0009](../docs/decisions/ADR-0009-operational-memory-editor-and-consistency.md), [docs/architecture/operational-context.md](../docs/architecture/operational-context.md).

## DEC-015 — Biblioteca de Skills, Terminal Real e Credential Store (Fase 5)
- **Status:** Aceita (implementada e validada na Fase 5 em 2026-12-18)
- **Decisão:** Padronizar skills em `<dataDir>/skills/global/` (global) e `<project.rootPath>/.agents/skills/` (projeto), com estrutura canônica `<categoryFolder>/<skillSlug>/SKILL.md` (10 categorias padrão + personalizadas) e descoberta compatível com skills planas instaladas via `npx skills add`. Reutilizar `MarkdownEditorPane` em `src/shared/components/`. Executar o terminal real de skills via `spawn(command, [], { shell: true })` (`cmd.exe` no Windows / `/bin/sh` no POSIX, `cwd` resolvido apenas no `main`, linha única, confirmação explícita, `taskkill.exe /T /F` + `SIGKILL` fallback, sem alegar sandbox própria). Implementar o Credential Store via `electron.safeStorage` recusando `basic_text` e `unknown`, com ciphertext em `<dataDir>/credentials/credentials.vault.json` (`0o600`), apenas referências em `app_preferences` (`schemaVersion = 3`) e IPC estritamente **write-only** (sem canal `credentials:get`; `readSecretInternal` exclusivo do `main`).
- **Justificativa:** Zero novas dependências (evita `node-pty`/`node-gyp`), compatibilidade nativa com `@scope/pkg` em `npx skills add`, proteção contra sobrescrita/exfiltração de credenciais e prontidão direta para a Fase 6 (IA).
- **Referências:** [ADR-0010](../docs/decisions/ADR-0010-skills-library-terminal-and-credentials.md), [docs/interface/skills-and-editor.md](../docs/interface/skills-and-editor.md), [docs/security/privacy.md](../docs/security/privacy.md).

## DEC-016 — Gateway de IA no Processo Principal, Questionário Adaptativo e Transparência de Escopo (Fase 6)
- **Status:** Aceita (implementada e validada na Fase 6 em 2026-12-18)
- **Decisão:** Executar todas as chamadas HTTPS de IA exclusivamente no processo principal (`HttpAiGateway` via `fetch` nativo do Node.js, zero novas dependências), com allowlist fixa de origens HTTPS oficiais (`google-gemini` `v1/interactions` com `store: false`, `openai` `v1/chat/completions` com `store: false`, `anthropic` `v1/messages`), `redirect: 'error'`, leitura limitada a `1 MB`, timeout `60 s`, `AbortController` (`cancelRequest` e `cancelAll()` no `shutdown`), proteção anti-TOCTOU (`expectedConfig` → `AI_CONFIG_CHANGED`), redação de segredos em erros (`redactSecret`) e `safeAiLogger`. Persistir apenas `ai.config` e `ai.discovered_models` em `app_preferences` (`schemaVersion = 3`). Rejeitar modelos Gemini legados (`gemini-1.5-*`, `gemini-2.0-*`, `gemini-2.5-*`, `gemini-4-argon`, inclusive com prefixo `models/`). Exigir revisão prévia do payload textual exato e `confirmed === true` nas 4 chamadas externas. Restringir o questionário adaptativo de 3–10 perguntas exclusivamente à criação de skills e adotar edição assistida por instrução direta com diff unificado (sem questionário) para skills e documentos de memória, aplicando ao editor (Undo) sem gravar automaticamente em disco.
- **Justificativa:** Garante que nenhuma chave ou dado saia da máquina sem consentimento informado, elimina SSRF e mantém zero novas dependências e `schemaVersion = 3`.
- **Referências:** [ADR-0011](../docs/decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md), [docs/security/privacy.md](../docs/security/privacy.md), [docs/interface/skills-and-editor.md](../docs/interface/skills-and-editor.md).

## DEC-017 — Histórico Analítico, Comparação de Execuções e Política de Retenção (Fase 7)
- **Status:** Aceita (implementada e validada na Fase 7 em 2026-12-18)
- **Decisão:** Implementar histórico analítico, comparação lado a lado de execuções, relatórios Markdown e planos de melhoria baseados em evidências diretamente sobre `node:sqlite` (`schemaVersion = 3`, zero novas migrações e zero novas dependências), reutilizando os índices da migração `0002_event_core` e `json_valid`/`json_type`/`json_extract`. Preservar **retenção indefinida por padrão** (nunca excluir histórico automaticamente), expondo tamanho em disco (`sqlite` + `-wal` + `-shm`), exportação local atômica (`.tmp` exclusivo `O_CREAT | O_EXCL | NOFOLLOW_FLAG` + `renameSync`) para relatórios `.md` e backups `.json` em streaming, e exclusão explícita de sessões com `confirmed === true` (removendo eventos + sessão em transação e preservando `ingestion_cursors` para evitar reimportação silenciosa). Limitar varreduras analíticas aos `25.000` eventos mais recentes no recorte (`ORDER BY occurred_at DESC, rowid_seq DESC LIMIT ?`, filtrando por data via subconsulta indexada em `sessions` e `session_id IS NULL`), sinalizando truncamento global e `eventsOmittedByTruncation` por sessão. Manter fora de escopo tokens/custo estimado, métricas de desempenho de skills e replay animado.
- **Justificativa:** Garante previsibilidade de memória e latência em projetos com milhares de eventos sem sacrificar retenção local-first, sem migrações desnecessárias e sem introduzir dados estimados ou dependências extras.
- **Referências:** [ADR-0012](../docs/decisions/ADR-0012-analytical-history-comparison-and-retention.md), [docs/data/local-persistence.md](../docs/data/local-persistence.md), [docs/testing/strategy.md](../docs/testing/strategy.md).

## DEC-018 — Captura Passiva de Claude Code e Codex (Fase 8)
- **Status:** Confirmada
- **Decisão:** Observar Claude Code e Codex apenas pela leitura dos transcripts locais, após autorização por projeto, sem hooks, regras ou escrita em arquivos.
- **Justificativa:** Os transcripts já contêm ferramentas, arquivos e vínculos de subagentes. Hooks acrescentariam alteração de configuração sem dados novos relevantes.
- **Referências:** [ADR-0013](../docs/decisions/ADR-0013-passive-claude-code-and-codex-capture.md).

## DEC-019 — Transcripts como Fonte Principal, Captura em Tempo Real e Máscara de Segredos
- **Status:** Confirmada
- **Decisão:** As ferramentas do Antigravity vêm do transcript. A leitura dos três harnesses usa ciclos curtos com limite de tempo, e segredos reconhecíveis são ocultados antes de gravar.
- **Referências:** [ADR-0014](../docs/decisions/ADR-0014-transcripts-as-primary-source-and-real-time-capture.md).

## DEC-020 — Handoff entre Harnesses como Direção do Roadmap
- **Status:** Substituída pela DEC-025 em 2026-12-23
- **Decisão:** A Fase 9 busca fazer ferramentas diferentes colaborarem: uma planeja, outra implementa e outra revisa, com devolução quando necessário.
- **Consequências:** Contraria o limite da DEC-005 de não iniciar sessões. Até o novo ADR ser aceito, a DEC-005 continua valendo.
- **Referências:** [cross-harness-handoff.md](../docs/product/cross-harness-handoff.md).

## DEC-021 — README por Branch e Fluxo de Integração
- **Status:** Confirmada pelo mantenedor em 2026-12-22
- **Decisão:** O README da `main` apresenta e ensina a usar o produto. O da `staging` orienta quem desenvolve. O trabalho entra na `staging` e segue para a `main` por pull request, preservando o README da `main`.
- **Referências:** [CONTRIBUTING.md](../CONTRIBUTING.md).

## DEC-022 — Caminhos e Commits em Inglês
- **Status:** Confirmada pelo mantenedor em 2026-12-22; o idioma da documentação mudou na DEC-026
- **Decisão:** Pastas, arquivos e mensagens de commit usam inglês. O texto da documentação continua em português.
- **Consequências:** As pastas de `docs/` foram renomeadas e as mensagens dos commits de 2026-12-22 foram traduzidas, o que mudou os hashes desses commits.
- **Referências:** [docs/README.md](../docs/README.md), [CONTRIBUTING.md](../CONTRIBUTING.md).

## DEC-023 — Consumo de Tokens e Detecção de Loops
- **Status:** Confirmada pelo mantenedor em 2026-12-22
- **Decisão:** Gravar o consumo informado por cada ferramenta e apontar trechos repetitivos. Nenhum preço vem no aplicativo e nenhum consumo é estimado. O painel do fluxograma mostra só a sessão aberta; o total por período fica na aba **Consumo**.
- **Consequências:** Substitui a parte dos ADRs 0006, 0012 e 0013 que excluía tokens e custo.
- **Referências:** [ADR-0015](../docs/decisions/ADR-0015-token-usage-and-loop-detection.md).

## DEC-024 — Aprovação Única do Plano no Orquestrador
- **Status:** Substituída pela DEC-025 em 2026-12-23, sem implementação nesta base
- **Decisão:** No orquestrador entre harnesses, a pessoa aprovaria só o plano, e o resto seguiria sozinho dentro de limites obrigatórios.

## DEC-025 — Orquestração entre Harnesses Arquivada
- **Status:** Confirmada pelo mantenedor em 2026-12-23
- **Decisão:** Arquivar a orquestração entre harnesses. O Agent Control continua observando, sem iniciar sessões nem enviar tarefas.
- **Justificativa:** A funcionalidade não se provou eficiente para o mantenedor.
- **Consequências:** Substitui a DEC-020 e a DEC-024. A DEC-005 continua valendo. O plano de execução saiu do repositório e segue no histórico do Git.
- **Referências:** [cross-harness-handoff.md](../docs/product/cross-harness-handoff.md).

## DEC-026 — Documentação Pública em Inglês
- **Status:** Pedida pelo mantenedor em 2026-12-23
- **Decisão:** Os dois READMEs, os documentos importantes e as imagens deles ficam em inglês. Entram `AGENTS.md`, `CONTRIBUTING.md`, o modelo de pull request e os documentos por tema de `docs/`.
- **Consequências:** Substitui a parte da DEC-022 sobre o texto da documentação. ADRs, `testing/startup-audit.md`, o handoff arquivado, `.agent-control/` e os comentários do código seguem em português.
- **Referências:** [AGENTS.md](../AGENTS.md), [docs/README.md](../docs/README.md).

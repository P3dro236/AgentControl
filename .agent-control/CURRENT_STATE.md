# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-18  
**Fase atual do roadmap:** **Fase 4 — Memória concluída** (pronto para iniciar a **Fase 5 — Skills**).

> **Separação rigorosa:** fundação desktop (Fase 0), núcleo de eventos/file watcher (Fase 1), integração **Antigravity** (Fase 2), **fluxograma visual interativo + árvore de arquivos e diffs** (Fase 3) e **memória operacional em Markdown** (Fase 4) estão implementados e validados. Skills, IA, histórico analítico e adaptadores Claude Code/Codex pertencem às Fases 5–8 e **ainda não estão implementados**.

## Inspeção Real do Repositório

- **Branch `main`:** integrada via fast-forward com a Fase 3 (`0b9af23`, local, sem `push`).
- **Branch atual de trabalho:** `feat/phase-4-memory` (commits incrementais da Fase 4, local, sem `push`).
- **Dependências:** nenhuma nova dependência adicionada nas Fases 1–4 (`react` e `react-dom` apenas).
- **Implementado na Fase 4 (`src/`):**
  - `src/core/domain/context-memory.ts`: domínio puro com escopos `project` e `global`, 7 arquivos mínimos (`REQUIRED_PROJECT_MEMORY_FILES`), 4 complementares (`OPTIONAL_PROJECT_MEMORY_FILES`), 3 recomendados globais (`GLOBAL_RECOMMENDED_MEMORY_FILES`), status de slot (`present`, `empty`, `missing`, `too_large`), `truncated` opcional, geradores de prompt (`buildProjectOnboardingPrompt`, `buildGlobalOnboardingPrompt`, `buildConsistencyReconciliationPrompt`) e analisador somente leitura `analyzeMemoryConsistency` (4 categorias: `broken_path`, `divergent_command`, `dependency_mismatch`, `code_incompatibility`). `modules.ts` atualizado com `context-manager` ativo.
  - `src/core/use-cases/manage-projects.ts`: adicionado `UpdateProjectMemoryLocationUseCase` (reutiliza `projects.memory_location`, schema permanece `v3`).
  - `src/shared/utils/markdown-parser.ts`: parser Markdown AST/inline puro em TypeScript (`parseMarkdownDocument`, `parseInlineTokens`, `toggleMarkdownTaskAtLine`, `replaceMarkdownBlockText`) com `sanitizeHref` rejeitando controles ASCII, URLs protocol-relative/mistas (`//`, `\\`, `/\`, `\/`) e esquemas não autorizados (`javascript:`, `data:`, `vbscript:`).
  - `src/infrastructure/filesystem/markdown-memory-store.ts`: `MarkdownMemoryStore` com caminhos local (`.agent-control/`), central (`<dataDir>/memory/projects/<projectId>/`) e global (`<dataDir>/memory/global/`); `initializeStructure` cria apenas diretórios (nunca inventa `.md`); `openNoFollow` (`O_NOFOLLOW`, `ELOOP`/`EMLINK` → `SYMLINK_BLOCKED`); `probeSlotStatus` com `StringDecoder('utf8')` em chunks de 4 KB; leitura com `fd` único (`512 KB`); escrita com `createOnly` (`O_EXCL`); rejeição de traversal, `:`, `-`, `.md`, controles ASCII e nomes reservados do Windows; `validateProjectConsistency` somente leitura.
  - `src/main/` & `src/preload/`: 22 canais IPC seguros (incluindo os 6 novos `context:get-status`, `context:set-location`, `context:init-structure`, `context:read-file`, `context:write-file`, `context:validate-consistency`).
  - `src/shared/components/MarkdownRenderer.tsx`, `src/modules/context/MarkdownEditorPane.tsx` e `src/modules/context/MemoryWorkspacePanel.tsx`: renderizador React sem `dangerouslySetInnerHTML`, abas estilo VS Code (ponto de modificação e confirmação inline ao fechar), modo Visual por padrão (arquivos novos vazios abrem em Raw), modo Raw no menu `⋯`, `Copiar` sempre copiando Markdown bruto, `Desfazer`/`Refazer` (limite 100 por aba), `Ctrl+S`, `contextVersionRef` + `pendingOps`, preservação de edições concorrentes durante `save`, cache de abas por contexto (`tabsByContextRef`, LRU 10) e preservação entre abas principais via `.memory-tab-host[hidden]` em `MonitoringStage.tsx`, botão `Memória operacional` ativo em `RightDrawer.tsx` e tag `Fase 4` na barra de status.
- **Testes automatizados (`tests/`):** 19 arquivos, **84 testes** passando (incluindo autoconsistência na própria pasta `.agent-control/` do Agent Control com `onboardingCompleted === true` e `0` divergências).
- **Smoke test Electron:** `AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0` (Windows).
- **Code Review independente (Fase 4):** Rodada 1 (`REPROVADO`: 3 `ALTO`, 6 `MÉDIO`, 4 `BAIXO` — todos corrigidos em `853ef92`); Rodada 2 (**`APROVADO`**: `0` crítico, `0` alto, `0` médio, `2` baixo não bloqueantes registrados em `TODO.md`).
- **Implementado na Fase 3 (`src/`):**
  - `src/core/domain/session-graph.ts`: projeção pura `projectSessionGraph`, `collectProjectFileChanges`, `normalizeProjectRelativePath` (POSIX/Windows), 3 layouts (`GRAPH_LAYOUT_IDS`: `hierarchy`, `swimlanes`, `radial`), nós centrais (`user`/`agent`/`subagent`), nós auxiliares de ferramentas agrupados por `(agentId, toolName)`, arestas direcionais bidirecionais (`hasOppositePair`, `isReturnFlow`), roteamento de `outbound` sem `toAgentId` sem self-loop, preservação pós-conclusão (`isActive: false`) e motivos de dados incompletos (`observedLate`, `isTruncated`, `inferred`, `metadata-only`). `modules.ts` atualizado com `session-graph` ativo.
  - `src/core/domain/project-files.ts`: diff textual unificado limitado (`computeUnifiedTextDiff`) com normalização `CRLF`, corte de prefixo/sufixo comuns e `Int32Array` LCS limitado a `600.000` células (`too-large`).
  - `src/core/use-cases/get-session-graph.ts` & `SqliteEventRepository`: paginação por `afterRowSeq` até `5.000` eventos (`isTruncated`), suporte a `order: 'desc'` em `EventQueryFilter` para buscar os `200` eventos `file.*` mais recentes por tipo.
  - `src/infrastructure/persistence/sqlite-preferences-repository.ts`: repositório `PreferencesRepositoryPort` sobre a tabela `app_preferences` (migração `0001`, schema permanece `v3`).
  - `src/infrastructure/filesystem/project-files-inspector.ts`: árvore sob demanda (`MAX_TREE_DEPTH = 6`, `MAX_TREE_ENTRIES = 1500`, flags independentes `entriesTruncated`/`depthTruncated`) e diff honesto via Git `HEAD` (`execFileSync` sem shell, `--show-toplevel`, verificação de `cat-file -t === 'blob'`, limite `256 KB`, detecção de binário, remoção rastreada, rejeição de traversal/`:`/symlinks, suporte a nomes com `..` como `[...slug].ts`).
  - `src/main/` & `src/preload/`: 16 canais IPC seguros (incluindo os 5 novos `sessions:get-graph`, `preferences:get-graph-layout`, `preferences:set-graph-layout`, `files:list-tree`, `files:get-diff`).
  - `src/modules/graph/` & `src/modules/files/`: `graph-layouts.ts` (3 layouts determinísticos com separação geométrica `22px` para ida e volta), `SessionGraphCanvas.tsx` (canvas escurecido no estado vazio, zoom, seletor rápido de layout, `<title>` + papel implícito `graphics-document`, animação apenas quando `active` e desativada sob `prefers-reduced-motion`), `GraphInspectorPanel.tsx` (`Mensagens`, `Ferramentas` com expandir/resumir comando e `<details>` para entrada/saída, `Arquivos` com `Ver diff`, `Histórico`), `ProjectFilesPanel.tsx` (alterações `harness` vs `filesystem` + árvore expansível + diff unificado/estados honestos).
  - Shell atualizado: `ProjectsRail.tsx` (sessões selecionáveis), `RightDrawer.tsx` (configurações de visualização do fluxograma persistidas no SQLite), `MonitoringStage.tsx` (abas `Fluxograma`, `Arquivos e Diffs`, `Integração e Eventos` + barra de status técnica persistente), `App.tsx` (guardas anti-race-condition incluindo `layoutModifiedByUserRef` e verificação de `result.ok`).
- **Testes automatizados (Fase 3):** 16 arquivos, 69 testes (ampliado para 19 arquivos e 84 testes na Fase 4).
- **Smoke test Electron:** `AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0` (Windows).
- **Code Review independente (Fase 3):** Rodada 1 (`REPROVADO`: 2 `ALTO`, 8 `MÉDIO`, 4 `BAIXO` — corrigidos em `e5012a1`); Rodada 2 (`REPROVADO`: 1 `ALTO` de regressão `truncated` compartilhado + 1 `BAIXO` `unavailableDiff` — corrigidos em `929b16c`); Rodada 3 (**`APROVADO`**: `0` crítico, `0` alto, `0` médio, `0` baixo).

## Pendências e Itens Registrados para Próximas Fases

1. **Validação em Linux** (build, `file://`, watchers, symlinks e smoke test em CI/ambiente alvo).
2. **Arquivo `LICENSE`** na raiz após confirmação da licença pelo mantenedor.
3. **Melhorias `BAIXO` / sugestões não bloqueantes registradas:**
   - Fase 1: unificar convenção de `index` em `IncrementalIngestResult.rejected`; ampliar testes de `file-observer` e `watcher-coordinator`.
   - Fase 2: usar `StringDecoder('utf8')` em `reconstructPendingTools`; aplicar `trimNonEmpty` em `toolCall.name`/`id`; ampliar testes explícitos dos perfis `detailed`/`diagnostic`.
   - Fase 3: fatiar subfunções em `projectSessionGraph` e `inspectProjectFileDiff`; considerar migração futura de `execFileSync`/`readFileSync` para APIs assíncronas; ampliar testes de symlinks, repo sem `HEAD` e paginação `> 5.000` eventos.
   - Fase 4: desabilitar `Abrir no editor` na view de consistência também para arquivos `too_large` (`> 512 KB`); checar `contextVersionRef` nos callbacks de `copyToClipboard` antes de chamar `setFeedback`; ampliar testes de symlink de diretório e troca de projeto durante `save`/`reload` em voo.

## Próxima Tarefa Recomendada

1. Integrar `feat/phase-4-memory` em `main` via fast-forward (quando aprovado pelo mantenedor).
2. Iniciar a **Fase 5 — Skills** (`feat/phase-5-skills`): biblioteca global e por projeto, editor estilo VS Code reutilizando o `MarkdownRenderer`/editor da Fase 4, CRUD, importação/exportação, terminal real e `npx skills add`, movimentação entre escopos e detecção de conflitos.

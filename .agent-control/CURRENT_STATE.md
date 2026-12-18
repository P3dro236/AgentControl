# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-18  
**Fase atual do roadmap:** **Fase 3 — Fluxograma concluída** (pronto para iniciar a **Fase 4 — Memória**).

> **Separação rigorosa:** fundação desktop (Fase 0), núcleo de eventos/file watcher (Fase 1), integração **Antigravity** (Fase 2) e **fluxograma visual interativo + árvore de arquivos e diffs** (Fase 3) estão implementados e validados. Gerenciador de memória automatizado, skills, IA, histórico analítico e adaptadores Claude Code/Codex pertencem às Fases 4–8 e **ainda não estão implementados**.

## Inspeção Real do Repositório

- **Branch `main`:** integrada via fast-forward com a Fase 2 (`e6216c8`, local, sem `push`).
- **Branch atual de trabalho:** `feat/phase-3-flowchart` (commits incrementais da Fase 3, local, sem `push`).
- **Dependências:** nenhuma nova dependência adicionada nas Fases 1–3 (`react` e `react-dom` apenas).
- **Implementado na Fase 3 (`src/`):**
  - `src/core/domain/session-graph.ts`: projeção pura `projectSessionGraph`, `collectProjectFileChanges`, `normalizeProjectRelativePath` (POSIX/Windows), 3 layouts (`GRAPH_LAYOUT_IDS`: `hierarchy`, `swimlanes`, `radial`), nós centrais (`user`/`agent`/`subagent`), nós auxiliares de ferramentas agrupados por `(agentId, toolName)`, arestas direcionais bidirecionais (`hasOppositePair`, `isReturnFlow`), roteamento de `outbound` sem `toAgentId` sem self-loop, preservação pós-conclusão (`isActive: false`) e motivos de dados incompletos (`observedLate`, `isTruncated`, `inferred`, `metadata-only`). `modules.ts` atualizado com `session-graph` ativo.
  - `src/core/domain/project-files.ts`: diff textual unificado limitado (`computeUnifiedTextDiff`) com normalização `CRLF`, corte de prefixo/sufixo comuns e `Int32Array` LCS limitado a `600.000` células (`too-large`).
  - `src/core/use-cases/get-session-graph.ts` & `SqliteEventRepository`: paginação por `afterRowSeq` até `5.000` eventos (`isTruncated`), suporte a `order: 'desc'` em `EventQueryFilter` para buscar os `200` eventos `file.*` mais recentes por tipo.
  - `src/infrastructure/persistence/sqlite-preferences-repository.ts`: repositório `PreferencesRepositoryPort` sobre a tabela `app_preferences` (migração `0001`, schema permanece `v3`).
  - `src/infrastructure/filesystem/project-files-inspector.ts`: árvore sob demanda (`MAX_TREE_DEPTH = 6`, `MAX_TREE_ENTRIES = 1500`, flags independentes `entriesTruncated`/`depthTruncated`) e diff honesto via Git `HEAD` (`execFileSync` sem shell, `--show-toplevel`, verificação de `cat-file -t === 'blob'`, limite `256 KB`, detecção de binário, remoção rastreada, rejeição de traversal/`:`/symlinks, suporte a nomes com `..` como `[...slug].ts`).
  - `src/main/` & `src/preload/`: 16 canais IPC seguros (incluindo os 5 novos `sessions:get-graph`, `preferences:get-graph-layout`, `preferences:set-graph-layout`, `files:list-tree`, `files:get-diff`).
  - `src/modules/graph/` & `src/modules/files/`: `graph-layouts.ts` (3 layouts determinísticos com separação geométrica `22px` para ida e volta), `SessionGraphCanvas.tsx` (canvas escurecido no estado vazio, zoom, seletor rápido de layout, `<title>` + papel implícito `graphics-document`, animação apenas quando `active` e desativada sob `prefers-reduced-motion`), `GraphInspectorPanel.tsx` (`Mensagens`, `Ferramentas` com expandir/resumir comando e `<details>` para entrada/saída, `Arquivos` com `Ver diff`, `Histórico`), `ProjectFilesPanel.tsx` (alterações `harness` vs `filesystem` + árvore expansível + diff unificado/estados honestos).
  - Shell atualizado: `ProjectsRail.tsx` (sessões selecionáveis), `RightDrawer.tsx` (configurações de visualização do fluxograma persistidas no SQLite), `MonitoringStage.tsx` (abas `Fluxograma`, `Arquivos e Diffs`, `Integração e Eventos` + barra de status técnica persistente), `App.tsx` (guardas anti-race-condition incluindo `layoutModifiedByUserRef` e verificação de `result.ok`).
- **Testes automatizados (`tests/`):** 16 arquivos, **69 testes** passando.
- **Smoke test Electron:** `AGENT_CONTROL_SMOKE_OK schemaVersion=3`, exit code `0` (Windows).
- **Code Review independente (Fase 3):** Rodada 1 (`REPROVADO`: 2 `ALTO`, 8 `MÉDIO`, 4 `BAIXO` — corrigidos em `e5012a1`); Rodada 2 (`REPROVADO`: 1 `ALTO` de regressão `truncated` compartilhado + 1 `BAIXO` `unavailableDiff` — corrigidos em `929b16c`); Rodada 3 (**`APROVADO`**: `0` crítico, `0` alto, `0` médio, `0` baixo).

## Pendências e Itens Registrados para Próximas Fases

1. **Validação em Linux** (build, `file://`, watchers, symlinks e smoke test em CI/ambiente alvo).
2. **Arquivo `LICENSE`** na raiz após confirmação da licença pelo mantenedor.
3. **Melhorias `BAIXO` / sugestões não bloqueantes registradas:**
   - Fase 1: unificar convenção de `index` em `IncrementalIngestResult.rejected`; ampliar testes de `file-observer` e `watcher-coordinator`.
   - Fase 2: usar `StringDecoder('utf8')` em `reconstructPendingTools`; aplicar `trimNonEmpty` em `toolCall.name`/`id`; ampliar testes explícitos dos perfis `detailed`/`diagnostic`.
   - Fase 3: fatiar subfunções em `projectSessionGraph` e `inspectProjectFileDiff`; considerar migração futura de `execFileSync`/`readFileSync` para APIs assíncronas; ampliar testes de symlinks, repo sem `HEAD` e paginação `> 5.000` eventos.

## Próxima Tarefa Recomendada

1. Integrar `feat/phase-3-flowchart` em `main` via fast-forward (quando aprovado pelo mantenedor).
2. Iniciar a **Fase 4 — Memória** (`feat/phase-4-memory`): estrutura local/central de memória em Markdown, contexto global e por projeto, prompt de onboarding, detecção de arquivos mínimos e editor visual/Raw com validação de consistência.

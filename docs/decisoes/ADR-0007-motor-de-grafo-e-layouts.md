# ADR-0007 — Motor de Grafo e Layouts Selecionáveis (Fase 3)

- Status: Aceito
- Decisão: Adotar canvas híbrido **SVG + React sem dependências externas**, alimentado por projeção pura em `src/core/domain/session-graph.ts` e algoritmos determinísticos de layout em `src/modules/graph/graph-layouts.ts`, oferecendo 3 modos selecionáveis (`hierarchy`, `swimlanes`, `radial`) persistidos em `app_preferences` (`graph.layout`).

## Contexto
A Fase 3 exige representar agentes e subagentes como nós centrais, mensagens enviadas e recebidas como conexões direcionais inspecionáveis (ida e volta), ferramentas como nós auxiliares conectados ao agente que as acionou, fases discretas, persistência visual após conclusão e múltiplos layouts prototipados sobre o mesmo modelo de dados ([experiencia-e-visualizacao.md](../interface/experiencia-e-visualizacao.md), [pending.md](../produto/pending.md)).

Foram comparadas duas abordagens:
1. **Biblioteca externa (`@xyflow/react` + `dagre`/`elkjs`):** adiciona centenas de kB ao bundle, dependências transitivas, folhas de estilo externas e atrito de simulação (`ResizeObserver`/`DOMMatrix`) em `jsdom`, além de dificultar a customização de raias temporais e deslocamento paralelo de pares bidirecionais.
2. **Canvas SVG + React dedicado em TypeScript puro (escolhida):** zero novas dependências em `package.json`, geometria 100% determinística e testável em unidade, acessibilidade nativa por teclado (`role="button"`, `tabIndex={0}`, `aria-label`), controle exato da paleta mineral (`1px solid` hairlines, zero gradientes/glows) e flexibilidade total para renderizar 3 paradigmas de layout sobre o mesmo `SessionGraphModel`.

## Decisão
- **Projeção pura desacoplada:** `projectSessionGraph` em `src/core/domain/session-graph.ts` (sem imports de Node, Electron ou React) transforma `SessionRecord` + `PersistedEvent[]` em `SessionGraphModel` contendo `actors`, `tools`, `edges`, `messages`, `fileChanges` e `timeline`.
- **Agrupamento de nós auxiliares de ferramentas:** invocações são agrupadas por `(agentId, toolName)` em nós satélites (`tool:<agentId>:<toolName>`), mantendo a lista completa de invocações individuais para inspeção lateral e preservando legibilidade em sessões longas.
- **Três layouts selecionáveis sobre o mesmo modelo:**
  1. `hierarchy` (**Hierárquico · Delegação**): camadas por profundidade de delegação, satélites de ferramentas acoplados ao agente invocador e curvas quadráticas deslocadas perpendicularmente (`22px` em cada direção, aproveitando a inversão do vetor normal entre ida e volta para que nunca se sobreponham).
  2. `swimlanes` (**Raias Temporais · Ida e Volta**): colunas por ator com linhas de vida verticais e setas horizontais cronológicas para cada mensagem/delegação, intercaladas com marcadores auxiliares de ferramentas.
  3. `radial` (**Radial · Hub de Ferramentas**): agente coordenador centralizado, subagentes e usuário em órbita interna e satélites de ferramentas em arcos externos ao redor do agente que os acionou.
- **Persistência da preferência:** o layout selecionado é salvo na tabela existente `app_preferences` (criada na migração `0001_initial_foundation`, chave `graph.layout`), mantendo o schema SQLite em `v3`.
- **Estados e movimento:** sessões `running` exibem indicação discreta de atividade e traço direcional animado (desativado sob `prefers-reduced-motion: reduce`). Sessões concluídas ou falhas permanecem visíveis com `isActive: false` (sem replay animado). Sem sessão ativa, o canvas é exibido escurecido mantendo o histórico lateral visível.

## Consequências
- Mantém `package.json` enxuto (`react` e `react-dom` apenas) e o build/teste determinístico em Windows e Linux.
- Todos os layouts são comparáveis com 1 clique na barra do canvas ou nas configurações da gaveta lateral.

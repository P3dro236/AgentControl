# Design System — Agent Control

Este documento registra **somente** decisões visuais já confirmadas na documentação oficial ([docs/interface/experiencia-e-visualizacao.md](../../docs/interface/experiencia-e-visualizacao.md)). **Não invente tokens ou valores não aprovados.**

> **Prioridade do roadmap:** o acabamento visual final está explicitamente adiado para depois da validação funcional e de captura ([docs/produto/roadmap.md](../../docs/produto/roadmap.md), [docs/produto/pending.md](../../docs/produto/pending.md)).

## Decisões Visuais Confirmadas

### Direção Estética
- Dark técnico, minimalista e de contraste funcional.
- **Evitar** gradientes e glows genéricos de IA.

### Paleta Base Confirmada

| Token / Nome | Hex |
|---|---|
| Obsidiana | `#0E0F0E` |
| Superfície | `#161816` |
| Papel mineral | `#ECECE7` |
| Cinza mineral | `#868A83` |
| Terracota | `#D96B43` |

### Movimento
- Animações servem para atividade e feedback (encaminhamento e retorno), sem comprometer a fluidez.
- Atualização incremental.
- Respeito obrigatório a `prefers-reduced-motion`.

## Base Inicial Implementada na Fase 0 (`src/app/styles/tokens.css`)

*Sujeita a evolução após validação funcional nas próximas fases:*
- **Superfície recessiva e hairline:** `--color-surface-recessed: #121412`, `--color-hairline: #252825` (`1px solid`).
- **Tipografia base:** pilha UI sans (`'Inter', 'Segoe UI', system-ui, sans-serif`) + monospace tabular (`'JetBrains Mono', 'Cascadia Mono', ui-monospace, monospace` com `font-variant-numeric: tabular-nums`).
- **Escala de espaçamento:** ritmo `4px` / `8px` (`--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-6: 24px`, `--space-8: 32px`), raio `--radius-sm: 4px`.
- **Transição base:** `--transition-fast: 140ms ease-out` (desativada sob `prefers-reduced-motion: reduce`).
- **Canvas esquemático (Fase 3):** grid mineral sutil (`24px`), estado vazio escurecido (`#0A0B0A`), nós vetoriais SVG com borda `1px`–`1.75px`, animação `graphDashFlow` (`stroke-dashoffset`) apenas em sessões `active` e desativada sob `prefers-reduced-motion: reduce`, e linhas de diff unificado sem gradientes (adição em `#ECECE7` 8%, remoção em `#D96B43` 14%).
- **Workbench de memória e editor Markdown (Fase 4):** reutiliza integralmente os tokens minerais sem gradientes ou sombras; coluna lateral de `300px`, abas estilo VS Code com linha superior terracota (`2px`) na aba ativa e indicador circular de modificação, superfície Visual com largura máxima de leitura (`78ch`), blocos de código/frontmatter em `--color-surface-recessed`, menu suspenso `⋯` com borda hairline `1px` e estados `empty`/`too_large` sinalizados em `--color-terracotta`. Ícones adicionais `BookOpenIcon` e `MoreHorizontalIcon` (`1.5px` stroke).
- **Workbench de skills, terminal e credenciais (Fase 5):** reutiliza integralmente `MarkdownEditorPane` (promovido para `src/shared/components/`) e a paleta mineral; banner de conflitos com borda terracota, faixa de ações da skill em `--color-surface`, gaveta inferior do terminal (`290px`) com console monospace em `--color-obsidian` (`stderr` em `--color-terracotta`, mensagens de sistema em `--color-mineral-gray`), e seção `Credenciais (SO)` no `RightDrawer`. Ícones adicionais `TerminalIcon` e `KeyIcon` (`1.5px` stroke).
- **Superfícies de IA e transparência (Fase 6):** cartão `AiScopeDisclosureCard`, painel `AiAssistedEditBar` (diff/Visual/Raw) e assistente `AiCreateSkillPanel` (3 etapas com indicador `aria-current="step"` em borda `--color-terracotta`), utilizando estritamente `--color-surface`, `--color-surface-recessed`, `--color-hairline` e `--color-paper` sem gradientes ou glows. Ícone adicional `SparklesIcon` (`1.5px` stroke).
- **Workbench analítico de histórico e métricas (Fase 7):** `HistoryWorkspacePanel` e seções extraídas (`HistoryOverviewSection`, `HistoryCompareSection`, `HistoryEventsSection`, `HistoryReportSection`) sobre os tokens minerais (`--color-surface`, `--color-surface-recessed`, `--color-hairline`, `--color-paper`, `--color-mineral-gray`, `--color-terracotta`), faixa de KPIs tabulares, tabela acessível de barras de uso/falhas de ferramentas sem gradientes, destaque de truncamento e falhas em `--color-terracotta`, e tabela comparativa lado a lado. Ícone adicional `HistoryIcon` (`1.5px` stroke).

## Pendente (Não Definido Ainda)

- **Tipografia:** famílias de fontes (UI e monospace), escala tipográfica, pesos e alturas de linha.
- **Espaçamento e geometria:** escala de espaçamento, grid, raios de borda, espessuras de borda e elevação/sombras.
- **Cores semânticas:** tokens de sucesso, erro, alerta, estado indisponível/inferido e estados interativos (`hover`, `focus`, `active`, `disabled`, selecionado).
- **Iconografia:** biblioteca de ícones e tamanhos padrão.
- **Especificação visual de componentes:** estilos detalhados para nós de agentes/subagentes, nós auxiliares de ferramentas, arestas direcionais, badges de fidelidade (`native` / `derived` / `inferred`), painéis laterais e editor Markdown.

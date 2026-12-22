# Design System — Agent Control

Este documento registra **somente** decisões visuais já confirmadas na documentação oficial ([docs/interface/experience-and-visualization.md](../../docs/interface/experience-and-visualization.md)). **Não invente tokens ou valores não aprovados.**

> **Prioridade do roadmap:** o acabamento visual final está explicitamente adiado para depois da validação funcional e de captura ([docs/product/roadmap.md](../../docs/product/roadmap.md), [docs/product/pending.md](../../docs/product/pending.md)).

## Decisões Visuais Confirmadas

### Direção Estética
- Mineral técnico, minimalista e de contraste funcional nos modos **Escuro** (padrão, obsidiana) e **Claro** (calcário quente).
- **Evitar** gradientes e glows genéricos de IA.

### Paleta Mineral em 2 Camadas (`src/app/styles/tokens.css`)

#### Camada 1 — Primitivos minerais (escuro e claro)

| Primitivo | Hex | Papel base |
|---|---|---|
| `--mineral-canvas-deep` | `#070807` | Fundo recessivo do mapa/grafo (contraste com as barras laterais) |
| `--mineral-obsidian` | `#0E0F0E` | Fundo da aplicação e tinta sobre acento sólido |
| `--mineral-recessed` | `#121412` | Superfícies recessivas, inputs e previews |
| `--mineral-surface` | `#161816` | Cartões, painéis e barras |
| `--mineral-elevated` | `#1D201D` | Elementos selecionados, elevados e KPI primário |
| `--mineral-hairline` | `#252825` | Divisórias sutis (`1px solid`) |
| `--mineral-border-strong` | `#343834` | Bordas estruturais e estados ativos |
| `--mineral-border-control` | `#686D65` | Bordas de inputs e controles (`>= 3:1`) |
| `--mineral-paper` | `#ECECE7` | Texto primário |
| `--mineral-muted` | `#A3A79F` | Texto secundário |
| `--mineral-gray` | `#868A83` | Metadados e texto atenuado |
| `--mineral-terracotta` | `#D96B43` | Acento sólido e foco |
| `--mineral-sage` | `#6FA87B` | Semântica de sucesso |
| `--mineral-ochre` | `#C99A49` | Semântica de aviso / atenção |
| `--mineral-rust` | `#E06C58` | Semântica de erro / falha |

##### Primitivos do Modo Claro (`:root[data-theme='light']`)

| Primitivo | Hex | Papel base |
|---|---|---|
| `--mineral-light-canvas-deep` | `#DCD8CE` | Fundo recessivo do mapa/grafo no modo claro |
| `--mineral-light-canvas` | `#EFECE6` | Fundo da aplicação (calcário quente) |
| `--mineral-light-recessed` | `#E5E2D9` | Superfícies recessivas, inputs e botões sem borda |
| `--mineral-light-surface` | `#FAF9F6` | Cartões, painéis e nós do grafo |
| `--mineral-light-elevated` | `#DCD8CE` | Hover, selecionados e KPI primário |
| `--mineral-light-hairline` | `#D9D5CA` | Divisórias sutis (`1px solid`) |
| `--mineral-light-border-strong` | `#BFBBB0` | Bordas estruturais, scrollbar e grid do grafo |
| `--mineral-light-border-control` | `#777B73` | Bordas de controles (`>= 3.3:1`) |
| `--mineral-light-ink` | `#1B1D1B` | Texto primário (`16.1:1` em superfície, `11.9:1` em elevado) |
| `--mineral-light-muted` | `#4B4F49` | Texto secundário (`7.9:1` em superfície, `5.9:1` em elevado) |
| `--mineral-light-gray` | `#555A52` | Metadados e texto atenuado (`6.7:1` em superfície, `4.97:1` em elevado) |
| `--mineral-light-terracotta` | `#9E3C19` | Acento sólido e foco (`6.4:1` com `--mineral-light-accent-ink: #FAF9F6`, `4.74:1` em elevado) |
| `--mineral-light-sage` | `#245F35` | Semântica de sucesso (`>= 5.34:1` em elevado, `5.27:1` em diff) |
| `--mineral-light-ochre` | `#7B4F0A` | Semântica de aviso (`>= 4.98:1` em elevado) |
| `--mineral-light-rust` | `#A83220` | Semântica de erro (`>= 4.70:1` em elevado, `4.60:1` em diff) |

#### Camada 2 — Tokens semânticos por papel

- **Superfícies:** `--color-bg-canvas` (mapa/grafo recessivo), `--color-bg-app`, `--color-bg-recessed`, `--color-bg-surface`, `--color-bg-elevated`.
- **Bordas:** `--color-border-hairline`, `--color-border-strong`, `--color-border-control` (`>= 3:1` em controles e inputs).
- **Texto:** `--color-text-primary`, `--color-text-secondary`, `--color-text-muted`.
- **Acento e contraste:** `--color-accent-solid` (`#D96B43`), `--color-accent-ink` (`#0E0F0E` sobre `#D96B43` para contraste AA em botões primários), `--color-accent-subtle` (`rgba(217, 107, 67, 0.14)`).
- **Semântica de status e diff:** `--color-status-success` (sálvia `#6FA87B`), `--color-status-warning` (ocre `#C99A49`), `--color-status-error` (ferrugem `#E06C58`), `--color-diff-add-bg` (`rgba(111, 168, 123, 0.12)`), `--color-diff-del-bg` (`rgba(224, 108, 88, 0.14)`).
- **Regra de disciplina CSS (`src/app/styles/app.css`):** zero hex/rgb/hsl hardcoded fora de `tokens.css`.

### Tipografia, Espaçamento, Dimensões e Z-Index

- **Famílias:** `--font-sans` (`"Inter", "Segoe UI", system-ui, -apple-system, sans-serif`) e `--font-mono` (`"JetBrains Mono", "Cascadia Mono", ui-monospace, SFMono-Regular, monospace`).
- **Escala tipográfica:** `--text-xs` (`0.75rem`), `--text-sm` (`0.8125rem`), `--text-base` (`0.875rem`), `--text-md` (`1rem`), `--text-lg` (`1.25rem`). Números, durações, datas e contadores usam `font-variant-numeric: tabular-nums` (`.tabular` e tabelas de histórico).
- **Espaçamento:** `--space-1` (`4px`), `--space-2` (`8px`), `--space-3` (`12px`), `--space-4` (`16px`), `--space-6` (`24px`), `--space-8` (`32px`).
- **Dimensões estruturais:** `--topbar-height` (`42px`), `--rail-width` (`248px`), `--drawer-width` (`280px`), `--inspector-width` (`320px`).
- **Raios e camadas (`z-index`):** `--radius-sm` (`4px`), `--radius-md` (`6px`), `--z-base` (`1`), `--z-sticky` (`10`), `--z-drawer` (`20`), `--z-popover` (`30`), `--z-modal` (`40`).

### Movimento e Acessibilidade

- **Curva e durações:** `--ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)`), `--motion-press` (`120ms`), `--motion-panel` (`180ms`), `--transition-fast` (`140ms var(--ease-out)`).
- **Restrições:** zero `transition: all`; animações e transições são desativadas globalmente sob `@media (prefers-reduced-motion: reduce)`.
- **Foco visível e alvos:** `:focus-visible` com `2px solid var(--color-accent-solid)` sem recorte por `overflow: hidden`; alvos interativos com área mínima `>= 24px`.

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
- **Workbench analítico de histórico e métricas (Fases 7 e D):** `HistoryWorkspacePanel` e seções extraídas (`HistoryOverviewSection`, `HistoryCompareSection`, `HistoryEventsSection`, `HistoryReportSection`) sobre os tokens semânticos (`--color-bg-surface`, `--color-bg-elevated`, `--color-bg-recessed`, `--color-border-hairline`, `--color-border-control`, `--color-text-primary`, `--color-text-secondary`, `--color-accent-solid`), faixa de KPIs tabulares com hierarquia visual diferenciando o KPI principal (`.history-kpi-cell--primary` / `.history-kpi-value--primary`) dos indicadores secundários, tabela acessível de barras de uso/falhas (`--color-status-success` e `--color-status-error`) sem gradientes, destaque de truncamento e falhas semânticos, e navegação APG por abas (`role="tablist"` / `role="tab"` / `role="tabpanel"`). Ícone adicional `HistoryIcon` (`1.5px` stroke).

## Notas de Evolução

- A migração completa de cores semânticas, hierarquia tipográfica, foco visível e remoção de valores hardcoded fora de `tokens.css` foi consolidada na branch `ui-refactor`.
- Especificações finas de componentes continuam evoluindo junto aos módulos em `src/modules/` e `src/shared/components/`.

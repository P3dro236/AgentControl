# Branch `style/graph-canvas-contrast`

Esta branch existe exclusivamente para **escurecer o fundo do mapa/grafo (`.graph-canvas`) e aumentar o contraste visual em relação às barras laterais** (`.projects-rail` e `.inspector-panel`) e à barra de ferramentas do grafo (`.graph-toolbar`).

## Escopo da alteração

- Introduz o token semântico `--color-bg-canvas` em `src/app/styles/tokens.css`:
  - **Modo escuro:** `--mineral-canvas-deep: #070807` (mais profundo que `--color-bg-app: #0e0f0e`, `--color-bg-recessed: #121412` e `--color-bg-surface: #161816`).
  - **Modo claro:** `--mineral-light-canvas-deep: #dcd8ce` (abaixo das barras `#faf9f6` e da toolbar `#e5e2d9`).
- Aplica `--color-bg-canvas` em `.graph-canvas` e `.graph-canvas--dimmed` (`src/app/styles/app.css`), mantendo o estado vazio e o carregamento recessivos e destacando o cartão central.
- Atualiza a tabela de tokens em `.agent-control/design/DESIGN_SYSTEM.md`.

## Origem

Criada a partir de `main` (`ded5ac7`).

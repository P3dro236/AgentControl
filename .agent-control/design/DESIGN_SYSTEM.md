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

## Pendente (Não Definido Ainda)

- **Tipografia:** famílias de fontes (UI e monospace), escala tipográfica, pesos e alturas de linha.
- **Espaçamento e geometria:** escala de espaçamento, grid, raios de borda, espessuras de borda e elevação/sombras.
- **Cores semânticas:** tokens de sucesso, erro, alerta, estado indisponível/inferido e estados interativos (`hover`, `focus`, `active`, `disabled`, selecionado).
- **Iconografia:** biblioteca de ícones e tamanhos padrão.
- **Especificação visual de componentes:** estilos detalhados para nós de agentes/subagentes, nós auxiliares de ferramentas, arestas direcionais, badges de fidelidade (`native` / `derived` / `inferred`), painéis laterais e editor Markdown.

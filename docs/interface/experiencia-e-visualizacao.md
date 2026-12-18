# Experiência e Visualização

## Direção
Interface desktop inspirada na organização de harnesses como Claude, Antigravity e Codex. Centro da experiência é o fluxo de execução, não um dashboard genérico.

## Navegação
Monitoramento como tela inicial; projetos como unidade central; alternância entre projetos/sessões; histórico lateral; menu retrátil à direita com Skills, arquivos/contexto, criação de skills e configurações.

## Fluxograma
- Agentes/subagentes como nós centrais.
- Mensagens enviadas e recebidas como conexões direcionais inspecionáveis.
- Ferramentas como pequenos nós auxiliares conectados ao agente que as acionou.
- Fases/status visíveis sem competir com mensagens.
- Animações indicam atividade, encaminhamento e retorno.
- Grafo permanece após conclusão.
- Seleção de agente abre painel lateral com mensagens, ferramentas, arquivos e histórico.

## Configurabilidade
Prototipar vários layouts com o mesmo modelo de dados. Usuário escolhe visualização nas configurações (persistida em `app_preferences`). Modos implementados na Fase 3 ([ADR-0007](../decisoes/ADR-0007-motor-de-grafo-e-layouts.md)): **Hierárquico** (delegação), **Raias Temporais** (ida e volta cronológica) e **Radial** (hub de ferramentas). Comparar legibilidade de delegação, ida/volta, associação de ferramentas, desempenho e inspeção.

## Estados
- Ativo: canvas atualizado em tempo real.
- Sem agentes: canvas escurecido e histórico lateral visível.
- Concluído: grafo preservado.
- Dados incompletos: indicar indisponibilidade sem inventar.

## Arquivos
Árvore de projeto, lista de alterações e diff quando versões existirem ([ADR-0008](../decisoes/ADR-0008-arvore-de-arquivos-e-diffs.md): limite de 256 KB, detecção de binários, remoção rastreada e indisponibilidade explícita sem Git/`HEAD`). Eventos do filesystem devem ser distinguíveis dos eventos do harness. Comandos podem ser expandidos integralmente ou apresentados resumidos.

## Paleta
- Obsidiana `#0E0F0E`
- Papel mineral `#ECECE7`
- Terracota `#D96B43`
- Superfície `#161816`
- Cinza mineral `#868A83`

Dark técnico, minimalista, contraste funcional. Evitar gradientes/glows genéricos de IA.

## Movimento
Animações para atividade e feedback, sem comprometer fluidez. Atualização incremental; respeitar `prefers-reduced-motion`.

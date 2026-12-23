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

## Consumo e loops
- Cada agente mostra tokens novos, parcela do total e, com preço cadastrado, o custo estimado. Uma barra repete a parcela.
- O botão **Consumo** do fluxograma abre um painel no lugar do inspetor, só com a sessão aberta: total, possíveis loops, agentes, passos que mais consumiram, modelos e linha do tempo. Os turnos aparecem quando a conversa inteira está aberta.
- O número principal são os tokens novos (entrada, saída e cache gravado). O cache relido aparece à parte, com uma explicação.
- A aba **Consumo** mostra o total de todas as sessões: hoje, 7 dias, 30 dias, tudo ou datas escolhidas, em todos os projetos ou só no atual. Traz um gráfico por dia (por mês em períodos longos, com tabela equivalente) e a divisão por ferramenta, modelo, projeto e conversa. Clicar em uma conversa a abre no fluxograma.
- Clicar em um loop abre a linha do tempo no primeiro evento dele, na sessão do agente que repetiu. O trecho fica marcado por cor, borda e ícone.
- A comparação de execuções mostra tokens, custo e loops lado a lado, incluindo os subagentes.
- Preços e limites ficam em **Opções > Consumo e Loops** ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)).

## Configurabilidade
Prototipar vários layouts com o mesmo modelo de dados. Usuário escolhe visualização nas configurações (persistida em `app_preferences`). Modos implementados ([ADR-0007](../decisions/ADR-0007-graph-engine-and-layouts.md)): **Hierárquico** (delegação) e **Radial** (hub de ferramentas). Comparar legibilidade de delegação, ida/volta, associação de ferramentas, desempenho e inspeção.

## Estados
- Ativo: canvas atualizado em tempo real.
- Sem agentes: canvas escurecido e histórico lateral visível.
- Concluído: grafo preservado.
- Dados incompletos: indicar indisponibilidade sem inventar.

## Arquivos
Árvore de projeto, lista de alterações e diff quando versões existirem ([ADR-0008](../decisions/ADR-0008-file-tree-and-diffs.md): limite de 256 KB, detecção de binários, remoção rastreada e indisponibilidade explícita sem Git/`HEAD`). Eventos do filesystem devem ser distinguíveis dos eventos do harness. Comandos podem ser expandidos integralmente ou apresentados resumidos.

## Paleta
- Obsidiana `#0E0F0E`
- Papel mineral `#ECECE7`
- Terracota `#D96B43`
- Superfície `#161816`
- Cinza mineral `#868A83`

Dark técnico, minimalista, contraste funcional. Evitar gradientes/glows genéricos de IA.

## Movimento
Animações para atividade e feedback, sem comprometer fluidez. Atualização incremental; respeitar `prefers-reduced-motion`.

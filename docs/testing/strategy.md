# Estratégia de Testes

## Prioridade
Integridade da captura e do modelo de eventos antes de fidelidade visual.

## Unitários
Parsers, schema canônico, deduplicação, ordenação, correlação, projeção do grafo, classificação de fidelidade, filtros, operações de contexto/skills e caminhos multiplataforma.

## Integração
Leitura incremental, retomada por cursor, persistência, file watcher, associação projeto/sessão, editor preservando Markdown, credential store, execução de comandos no terminal e **testes de volume** do histórico analítico (milhares de eventos/sessões em SQLite real, busca com escape de `LIKE`, truncamento explícito, exportação em streaming e exclusão transacional sem órfãos).

## Contrato de adaptadores
Usar fixtures reais anonimizadas ou formatos oficialmente documentados. Cobrir eventos desconhecidos, campos ausentes, versões futuras, logs truncados, duplicatas, timestamps fora de ordem e sessão observada tardiamente. Não inventar suporte.

## UI
Estados vazio/ativo/concluído; grafo com muitos nós; mensagens de ida/volta; painel lateral; histórico; seletor de visualização; editor visual/Raw; teclado/foco; movimento reduzido.

## Multiplataforma
Build e testes em Windows/Linux. Validar caminhos, permissões, watchers e credenciais.

## Aceitação
Integração só é funcional após capturar execução real e representar fielmente as relações fornecidas pelo harness.

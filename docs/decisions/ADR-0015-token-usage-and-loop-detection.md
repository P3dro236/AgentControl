# ADR-0015 — Consumo de Tokens por Agente e Detecção de Loops

- Status: Aceito
- Decisão: gravar o consumo que cada ferramenta já registra, somá-lo por agente, passo, modelo e turno, estimar o custo só com preços cadastrados pela pessoa e apontar trechos repetitivos da execução.
- Altera: [ADR-0006](ADR-0006-antigravity-integration.md), [ADR-0012](ADR-0012-analytical-history-comparison-and-retention.md) e [ADR-0013](ADR-0013-passive-claude-code-and-codex-capture.md), que descartavam os tokens.

## Contexto
O grafo mostra quem fez o quê, mas não onde o contexto foi gasto nem quando um agente andou em círculos. Os transcripts das três ferramentas já trazem o consumo de cada resposta. A leitura continua passiva e não gasta tokens.

## Decisão
1. **Evento próprio.** O consumo chega como `usage.reported` e vai para a tabela `usage_records` (migração `v6`), fora de `events`. Assim ele não altera a contagem de eventos, a pesquisa nem a exportação.
2. **Uma medição por resposta.** A chave é o ID nativo da resposta. O Claude Code repete a mesma resposta em várias linhas, com contagens parciais: vale o maior valor de cada campo. O Codex informa um total acumulado: conta-se a diferença.
3. **Quatro contagens separadas:** entrada, saída, cache lido e cache gravado. No Codex, o cache vem dentro da entrada e é descontado dela.
4. **Falta de dado não é zero.** Sem medição, a sessão mostra "sem dado". Agentes sem medição são contados à parte, e o total avisa que não os inclui.
5. **Sem preços embutidos.** Cada pessoa cadastra o preço por milhão de tokens de cada modelo. Sem preço, só os tokens aparecem. Todo custo é uma estimativa (`≈`), e `≥` indica que falta o preço de parte dos tokens.
6. **Turnos.** O consumo de um subagente vai para o turno do último pedido que ele recebeu até aquele momento. Assim, um subagente reutilizado divide o consumo entre os turnos que o usaram, e o que termina depois do turno seguinte começar continua no dele.
7. **Tokens novos em destaque.** O número principal soma entrada, saída e cache gravado. O cache lido fica à parte: é o contexto que já existia, reenviado a cada resposta. Em uma conversa longa, um pedido simples relê centenas de milhares de tokens e gera poucos. Somado ao total, ele esconderia o que o pedido gastou. Parcelas e rankings também usam os tokens novos; o custo inclui o cache lido, com o preço dele.
8. **Dois lugares, dois recortes.** O painel aberto no fluxograma mostra só a sessão aberta. A aba **Consumo** mostra o total, por período e por projeto. Os dias seguem o fuso do computador, e o consumo de cada subagente entra na conversa que o criou.
9. **Loops calculados na leitura.** Um loop é um palpite sobre eventos reais, por isso não vira evento nem é gravado. Mudar os limites vale na hora para o histórico inteiro.

| Loop | Condição |
|---|---|
| Edição repetida | O mesmo arquivo é editado 3 vezes, com uma falha ainda não resolvida entre as edições |
| Mesmo erro | A mesma chamada falha 3 vezes com a mesma assinatura de erro |
| Vaivém | 3 voltas entre os mesmos dois arquivos, com falhas no meio, ou entre os mesmos dois subagentes |

A assinatura ignora caminhos, linhas, horários, durações e IDs. Os outros números ficam: passar de 5 para 3 testes com falha é avanço, não loop. Entre duas repetições pode haver até 15 minutos. Os limites são editáveis em **Opções**.

## Consequências
- Os transcripts são relidos uma vez, o que recupera o consumo de sessões antigas cujos arquivos ainda existam. Sessões excluídas não voltam.
- Versões anteriores do aplicativo não abrem um banco `v6`.
- No perfil Essencial não há texto de erro nem comando, então a repetição de erro não é detectada. O consumo é capturado em todos os perfis.
- Editar várias vezes o mesmo arquivo sem falhas não é apontado. Um loop que não gera falha registrada passa despercebido.
- O custo não considera descontos, assinaturas nem faixas de preço do provedor.
- O formato do consumo é interno a cada ferramenta e pode mudar.

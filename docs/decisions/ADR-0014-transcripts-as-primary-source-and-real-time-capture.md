# ADR-0014 — Transcripts como Fonte Principal e Captura em Tempo Real

- Status: Aceito
- Decisão: as ferramentas do Antigravity passam a vir do transcript, a leitura dos três harnesses ganha um limite de tempo por ciclo com intervalo curto entre ciclos, e segredos reconhecíveis são ocultados antes de gravar.
- Altera: [ADR-0006](ADR-0006-antigravity-integration.md) (origem das ferramentas) e [ADR-0013](ADR-0013-passive-claude-code-and-codex-capture.md) (orçamento e ritmo da captura).

## Contexto
A auditoria de dezembro de 2026, feita com registros reais no Windows, mostrou subagentes do Claude Code aparecendo minutos depois do pedido, respostas de subagentes ausentes, falhas do Antigravity gravadas como sucesso e segredos salvos sem máscara.

## Decisão
1. **Subagente pendente.** O pedido de delegação cria um nó em espera na hora. Quando o transcript do filho surge, o vínculo usa o ID da chamada e o nó vira a sessão real.
2. **Resposta do subagente.** A última mensagem do filho aparece na sessão pai. No Claude Code, a entrega por `SubagentHandback` também encerra o turno do filho.
3. **Ferramentas do Antigravity pelo transcript.** Ele traz resultado, código de saída e falha, que os hooks não informam. Eventos de ferramenta dos hooks só são usados quando a conversa não tem transcript ou já foi capturada por eles. Os hooks continuam informando início, espera e fim da sessão.
4. **Projeto de cada conversa.** Vale a pasta registrada em `conversation_summaries.db`, aberto somente para leitura. Sem esse registro, vale a citação do caminho no início do transcript. Entre projetos aninhados, vence o mais específico.
5. **Ritmo.** Cada harness lê por até 250 ms por ciclo e continua no seguinte quando há mais dados. O intervalo é de 1 segundo com atividade recente e 3 segundos em repouso. A falha de um harness só atrasa ele mesmo.
6. **Releitura única.** Os cursores do Claude Code e do Antigravity mudaram de versão. Os transcripts são relidos uma vez para recuperar o que faltava, e a deduplicação por `nativeId` evita repetições.
7. **Segredos.** `src/core/events/secret-masking.ts` oculta formatos conhecidos (chaves de API, tokens, JWT, chaves privadas, senhas em endereços e pares nome/valor) antes do corte de texto, na ingestão e no coletor de hooks.

## Consequências
- Eventos já gravados não são reescritos: falhas antigas salvas como sucesso e segredos antigos permanecem até o usuário excluir a sessão.
- O mascaramento reconhece formatos, não garante que todo segredo seja encontrado.
- Uma sessão com comando em segundo plano aberto só é dada como encerrada após 15 minutos parada.
- Uma sessão excluída não volta na releitura. A exceção é a conversa excluída e depois retomada: se ela já existir de novo no banco, o histórico completo é relido.
- No Codex, ao retomar uma conversa excluída que estava compactada, as mensagens gravadas antes do primeiro ciclo de leitura não são capturadas.
- A primeira abertura relê o histórico em ciclos curtos.

# ADR-0013 — Captura Passiva de Claude Code e Codex por Transcripts Locais (Fase 8)

- Status: Aceito, alterado por [ADR-0014](ADR-0014-transcripts-as-primary-source-and-real-time-capture.md) e [ADR-0015](ADR-0015-token-usage-and-loop-detection.md)
- Decisão: observar o Claude Code e o Codex somente pela leitura incremental dos transcripts JSONL que as duas ferramentas já gravam no computador, sem hooks, regras ou qualquer escrita em arquivos do projeto ou do harness.

## Contexto
O Antigravity exigiu hooks e transcripts ([ADR-0006](ADR-0006-antigravity-integration.md)). Execuções reais do Claude Code 2.1.354 e do Codex 0.179.0 mostraram que os transcripts dos dois já contêm sessões, prompts, ferramentas, resultados, arquivos, subagentes e vínculos entre pai e filho. Hooks só adicionariam alteração de configuração do usuário e risco de duplicidade.

## Decisão
1. **Base comum.** `PassiveTranscriptAdapter` (`src/adapters/harness/transcript/`) implementa `HarnessAdapterPort` e concentra cursores, orçamento de leitura (32 MB por ciclo), retomada, vínculos de subagentes e encerramento por inatividade. Cada harness fornece apenas descoberta de sessões e tradução de linhas.
2. **Autorização antes de ler.** Sem integração habilitada para o projeto, nenhum transcript é lido. A pré-visualização informa que nenhum arquivo será alterado. A regra de diagnóstico não existe para esses harnesses.
3. **Associação ao projeto.** A sessão pertence ao projeto quando o `cwd` registrado é a raiz ou uma subpasta, com fronteira exata e sem diferenciar maiúsculas no Windows. Symlinks não são seguidos.
4. **Subagentes.** Cada subagente é uma sessão ligada ao pai por `agent.delegated`, a partir dos metadados do próprio filho. O histórico copiado do pai em um fork do Codex é descartado.
5. **Encerramento inferido.** Os transcripts não registram o fim da sessão. O adaptador emite `session.completed` com fidelidade `inferred` após 2 minutos de inatividade depois de um turno concluído, ou 15 minutos nos demais casos. No Claude Code, um turno também é considerado concluído quando todas as ferramentas já responderam, porque sessões remotas terminam sem resposta em texto. Se o agente chamar outra ferramenta, a sessão volta a rodar.
6. **IPC.** Cada harness tem os cinco canais `status`, `preview`, `configure`, `sync` e `uninstall`. O preload expõe métodos genéricos que recebem o harness e só alcançam o mapa fechado `INTEGRATION_CHANNELS`.
7. **Captura ao vivo.** O ciclo de 4 segundos sincroniza todas as integrações habilitadas. A falha de uma não impede a atualização das outras, mas aplica o intervalo de espera a todo o ciclo.

## Consequências
- Nenhum custo de tokens, dependência nova ou migração.
- O formato dos transcripts é interno às ferramentas e pode mudar. Tipos de linha desconhecidos são ignorados e JSON malformado vira diagnóstico.
- Tokens e conteúdo cifrado nunca são gravados.

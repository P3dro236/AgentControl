# Integração Codex

Implementada na Fase 8 por leitura passiva ([ADR-0013](../decisions/ADR-0013-passive-claude-code-and-codex-capture.md)). Verificada com o Codex 0.179.0 no Linux.

## Fonte
`~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl`. `CODEX_HOME` substitui `~/.codex`. Registros compactados (`.jsonl.zst`) também são lidos. A primeira linha (`session_meta`) informa o projeto e, em subagentes, a sessão pai.

## O que é capturado
| Evento | Origem |
|---|---|
| Prompts e respostas | mensagens do usuário e do agente |
| Ferramentas e falhas | chamadas e saídas ligadas por ID; comandos executados dentro de `exec` aparecem como ferramentas próprias |
| Arquivos | alterações aplicadas por `apply_patch` (criação, edição, remoção e renomeação) |
| Subagentes | metadados da sessão filha, nas duas versões de colaboração |
| Consumo de tokens e modelo | `token_count`: total acumulado da sessão, do qual se conta a diferença ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)) |
| Fim da sessão | inferido por inatividade |

## Perfis
- **Essencial:** metadados, sem texto de mensagens ou ferramentas.
- **Detalhado:** resumos de mensagens e ferramentas.
- **Diagnóstico:** payloads disponíveis nos registros. Não há regra opcional nem custo extra de tokens.

## Limitações
- Cada ciclo examina os 500 registros mais recentes do Codex, de todos os projetos, e acompanha até 200 deste projeto (subagentes incluídos). Os mais antigos não são importados.
- Os testes usam sessões reais da ferramenta contra um servidor de modelo simulado. O parser também foi conferido com registros reais de uso no Windows, somente leitura.
- O formato antigo (`user_message`, `exec_command_end`, `patch_apply_end`) é suportado a partir de implementações públicas de terceiros, sem execução real.
- Mensagens entre agentes podem vir cifradas. Nesse caso registra-se apenas que existiram.
- Quando a saída de uma ferramenta não informa sucesso ou falha, o estado fica desconhecido.
- Registros sem `token_count` ficam sem dado de consumo.
- Arquivos alterados por comandos de terminal não são atribuídos ao agente.

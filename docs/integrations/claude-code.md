# Integração Claude Code

Implementada na Fase 8 por leitura passiva ([ADR-0013](../decisions/ADR-0013-passive-claude-code-and-codex-capture.md)). Verificada com o Claude Code 2.1.354 no Linux.

## Fonte
- Sessões: `~/.claude/projects/<cwd codificado>/<sessão>.jsonl`. `CLAUDE_CONFIG_DIR` substitui `~/.claude`.
- Subagentes: `<sessão>/subagents/agent-<id>.jsonl` e `agent-<id>.meta.json`, que informa a chamada de origem e o agente pai.

## O que é capturado
| Evento | Origem |
|---|---|
| Prompts e respostas | linhas `user` e `assistant` |
| Ferramentas e falhas | `tool_use` e `tool_result` ligados por ID |
| Arquivos | `Write`, `Edit` e equivalentes concluídos com sucesso |
| Subagentes, inclusive aninhados e em segundo plano | pedido `Agent`/`Task`, que já mostra o subagente em espera, e metadados do subagente |
| Resposta do subagente | `SubagentHandback` ou a última mensagem dele, exibida também na sessão pai |
| Consumo de tokens e modelo | `message.usage` e `message.model`, uma vez por resposta mesmo que ela ocupe várias linhas ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)) |
| Fim da sessão | inferido por inatividade |

## Perfis
- **Essencial:** metadados, sem texto de mensagens ou ferramentas.
- **Detalhado:** resumos de mensagens e ferramentas.
- **Diagnóstico:** payloads disponíveis nos registros. Não há regra opcional nem custo extra de tokens.

## Limitações
- Cada ciclo acompanha as 50 sessões mais recentes do projeto e seus subagentes; as mais antigas não são importadas.
- Os testes usam sessões reais da ferramenta contra um servidor de modelo simulado. O parser também foi conferido com registros reais de uso no Windows, somente leitura.
- Interrupção, erros de API, resultados do modo de planejamento e arquivos de subagente do layout antigo são tratados, mas não foram observados nessas execuções.
- Arquivos alterados por comandos de terminal não são atribuídos ao agente. O observador local continua registrando essas mudanças.
- Se o usuário desativar a gravação de sessões no Claude Code, não há o que ler.

# Pendências e Itens Adiados

O trabalho aberto está no [roadmap](roadmap.md) e em [TODO.md](../../.agent-control/TODO.md). Aqui ficam os itens adiados e os limites do produto.

## Adiados ou fora do escopo
| Item | Estado |
|---|---|
| Métricas de desempenho das skills | Adiado |
| Replay animado de sessões antigas | Fora do escopo |
| Interface mobile | Fora do escopo |
| Terminal geral de agentes | Fora do escopo; terminal de skills permanece |
| Gestão de permissões dos harnesses | Fora do escopo |
| Backend, conta, telemetria, sincronização ou colaboração remota | Fora do escopo |
| Iniciar sessões ou enviar tarefas aos harnesses | Fora do escopo hoje; em revisão na [Fase 9](handoff-entre-harnesses.md) |

## Decisões técnicas abertas
- Captura contínua com a interface fechada.
- Correlação de delegação quando faltarem IDs nativos.
- Pontos em aberto do [handoff entre harnesses](handoff-entre-harnesses.md).

## Regras
1. Não presumir suporte sem evidência.
2. Fazer prova técnica antes de escolher dependência estrutural.
3. Registrar decisões relevantes em ADR.
4. Marcar eventos ausentes como indisponíveis.
5. Rotular inferências e preservar proveniência.
6. Não incluir item adiado sem decisão explícita.

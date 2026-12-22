# Pendências e Itens Adiados

## Explicitamente adiados/fora da primeira versão
| Item | Estado |
|---|---|
| Métricas de desempenho das skills | Adiado |
| Replay animado de sessões antigas | Fora do escopo |
| Interface mobile | Fora do escopo |
| Instaladores e releases | Posterior; inicialmente clone + npm |
| Claude Code e Codex | Implementados na Fase 8; falta validar com uso cotidiano e no Windows |
| Acabamento visual final | Depois da validação funcional |
| Terminal geral de agentes | Fora do escopo; terminal de skills permanece |

## Decisões técnicas abertas
- Runtime desktop e empacotamento multiplataforma.
- Biblioteca de grafo e algoritmo de layout.
- Banco local para eventos/índices.
- Formato e mecanismo real de log do Antigravity.
- Detecção de sessões em andamento.
- Correlação de delegação quando faltarem IDs nativos.
- Política técnica de compactação/limite de histórico, mantendo retenção indefinida como requisito.
- Estratégia de diff para binários, arquivos grandes e arquivos removidos.
- Lista e atualização de modelos padrão por provedor.

## Regras
1. Não presumir suporte sem evidência.
2. Fazer prova técnica antes de escolher dependência estrutural.
3. Registrar decisões relevantes em ADR.
4. Marcar eventos ausentes como indisponíveis.
5. Rotular inferências e preservar proveniência.
6. Não incluir item adiado sem decisão explícita.

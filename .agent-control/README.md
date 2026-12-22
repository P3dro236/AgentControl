# Memória Operacional — Agent Control (`.agent-control/`)

Esta pasta mantém a **memória operacional persistente** do desenvolvimento do **Agent Control**, voltada para humanos e agentes de programação. Seu objetivo é preservar continuidade, estado real, decisões confirmadas, pendências, instruções permanentes e histórico técnico entre sessões.

> **Fonte primária de verdade:** esta pasta **complementa**, nunca substitui, a documentação oficial em [docs/README.md](../docs/README.md) e no [README.md](../README.md) da raiz. Em caso de divergência, consulte os documentos originais e registre a contradição em vez de escolher arbitrariamente uma interpretação.

## Mapa de Arquivos

| Arquivo | Finalidade | Quando atualizar |
|---|---|---|
| [README.md](README.md) | Índice e guia de uso da pasta `.agent-control/` | Ao adicionar ou reorganizar arquivos da memória |
| [AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md) | Regras permanentes de trabalho, arquitetura, memória e versionamento Git incremental | Quando regras operacionais ou de processo mudarem |
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | Visão, problema, público, objetivos, não objetivos, escopo, restrições e princípios | Quando requisitos ou escopo do produto forem revisados |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Arquitetura, stack confirmada/pendente, módulos, integrações, eventos e persistência | Após decisões arquiteturais ou mudanças de contrato/módulos |
| [CURRENT_STATE.md](CURRENT_STATE.md) | Estado real do repositório, o que existe vs. o que falta, lacunas e próxima tarefa | Ao concluir qualquer marco ou fase relevante |
| [DECISIONS.md](DECISIONS.md) | Decisões técnicas, de produto e de processo **confirmadas** com justificativa | Sempre que uma nova decisão for confirmada (e ADR criada) |
| [TODO.md](TODO.md) | Investigações, pendências, próximas implementações, problemas e itens adiados | Ao concluir tarefas ou descobrir novas pendências/lacunas |
| [IMPLEMENTATION_HISTORY.md](IMPLEMENTATION_HISTORY.md) | Histórico cronológico de implementações, arquivos afetados, testes e resultados | A cada entrega técnica ou marco relevante |
| [design/DESIGN_SYSTEM.md](design/DESIGN_SYSTEM.md) | Decisões visuais confirmadas e tokens/elementos ainda pendentes | Quando tokens ou definições visuais forem aprovados |
| [design/UI_UX.md](design/UI_UX.md) | Diretrizes de interface, navegação, fluxos e estados confirmados e pendentes | Quando novos fluxos ou wireframes forem definidos |
| [logs/activity.md](logs/activity.md) | Registro cronológico conciso de marcos relevantes (não cópia de conversas) | Ao finalizar sessões ou marcos importantes |

## Ordem Obrigatória de Leitura para Agentes

Antes de iniciar qualquer tarefa no repositório:

1. Inspecione o estado do Git (`git status`, branch atual e últimos commits).
2. Leia [AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md).
3. Leia [CURRENT_STATE.md](CURRENT_STATE.md) e [TODO.md](TODO.md).
4. Consulte [DECISIONS.md](DECISIONS.md), [ARCHITECTURE.md](ARCHITECTURE.md) e [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) conforme o escopo.
5. Abra os documentos temáticos correspondentes em [docs/README.md](../docs/README.md).

## Nota sobre a Estrutura

O documento [docs/architecture/operational-context.md](../docs/architecture/operational-context.md) descreve uma estrutura inicial de **9 arquivos** como modelo para projetos monitorados pelo Agent Control. Esta memória operacional do próprio repositório possui **11 arquivos**, acrescentando [AGENT_INSTRUCTIONS.md](AGENT_INSTRUCTIONS.md) e [IMPLEMENTATION_HISTORY.md](IMPLEMENTATION_HISTORY.md) para reforçar governança e rastreabilidade durante o desenvolvimento.

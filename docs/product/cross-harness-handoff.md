# Handoff entre harnesses

> **Estado: planejado (Fase 9). Nada deste documento está implementado.** Hoje o Agent Control só observa. Os nomes de arquivos, tipos e canais abaixo são propostas.

> **O desenho e as etapas a seguir valem no [plano de execução](cross-harness-orchestration-plan.md).** Em caso de divergência, siga o plano. Este documento guarda a ideia original até a etapa 0 atualizá-lo.

## Ideia

Várias ferramentas de IA trabalhando na mesma tarefa, cada uma em um papel:

1. a primeira **planeja** e grava o plano;
2. a segunda **implementa** a partir dele;
3. a terceira **revisa** o resultado e, se achar problemas, devolve para a segunda.

O Agent Control passa o trabalho de uma para a outra e mostra a cadeia inteira no grafo. Exemplo: plano no Antigravity, implementação no Claude Code e revisão no Codex.

```mermaid
flowchart LR
    P["Planejar"] -->|plano| I["Implementar"]
    I -->|mudanças| R["Revisar"]
    R -->|correções pedidas| I
    R -->|aprovado| F["Concluído"]
```

## Princípios

- **Local.** SQLite, arquivos do projeto e processos locais. Nenhum servidor.
- **Observar e despachar são contratos separados.** `HarnessAdapterPort` continua só lendo. Uma porta nova, `HarnessDispatcherPort`, inicia a ferramenta de destino.
- **Contexto enxuto.** O pacote leva objetivo, plano, branch e critérios de aceite, nunca o transcript inteiro.
- **Controle da pessoa.** Aprovação manual por padrão. O modo automático é escolhido por regra.
- **Limites.** Número máximo de saltos, tempo máximo e cancelamento imediato.

## Fluxo

```mermaid
flowchart TD
    A["A origem termina a etapa e grava o pacote"] --> B["Gatilho: arquivo de plano, fim da sessão ou manual"]
    B --> C{"Limites e concorrência permitem?"}
    C -- Não --> X["rejected, com o motivo"]
    C -- Sim --> D{"Modo da regra"}
    D -- Manual --> E["pending_approval"]
    E -- Recusado --> X
    E -- Aprovado --> Q["queued"]
    D -- Automático --> Q
    Q --> S["Processo da ferramenta de destino"]
    S --> G["Eventos do destino ligados pelo handoffId"]
    S --> T["completed, failed ou canceled"]
```

## Pacote

Um Markdown por handoff em `.agent-control/handoffs/<handoffId>.md`:

```markdown
---
handoffId: "ho_exemplo"
chainId: "ch_exemplo"
role: "implement"
hop: 1
maxHops: 3
originHarness: "antigravity"
originSessionId: "sess_exemplo"
targetHarness: "claude-code"
branch: "feat/exemplo"
---

## Objetivo
## Escopo e arquivos
## Plano
## Critérios de aceite
## Achados da revisão
```

O estado fica no banco, não no arquivo. Assim o pacote não muda depois de aprovado.

## Estados

`draft`, `pending_approval`, `queued`, `dispatching`, `running`, `completed`, `failed`, `canceled` e `rejected`.

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending_approval
    draft --> queued : modo automático
    pending_approval --> queued : aprovado
    pending_approval --> rejected : recusado
    queued --> dispatching
    queued --> canceled
    dispatching --> running : processo iniciado
    dispatching --> failed : falha ao iniciar
    running --> completed : saída 0
    running --> failed : erro ou tempo esgotado
    running --> canceled : cancelado
```

## Segurança

1. Cada cadeia tem um `chainId` e conta os saltos. Ao atingir `maxHops`, o envio é recusado.
2. Só um handoff em execução por projeto e branch.
3. Processo iniciado com `spawn(bin, args, { shell: false })` e argumentos em lista. O `SkillsTerminalRunner` serve de modelo para cancelamento, tempo limite e limpeza de processos, mas ele usa `shell: true` e não deve ser reaproveitado para iniciar as ferramentas.
4. Caminhos validados contra traversal e symlinks, como em `src/infrastructure/filesystem/`.
5. O pacote passa por `src/core/events/secret-masking.ts` e nunca inclui `.env` nem credenciais.
6. O Agent Control não acrescenta opções que pulem as permissões da ferramenta de destino.
7. O texto do pacote veio de um agente. A tela de aprovação mostra o conteúdo, a pasta e o comando exatos.

## Decisões em aberto

| Questão | Por que importa |
|---|---|
| Rever o limite "não iniciar sessões nem enviar tarefas" | Ele vale hoje em [vision-and-requirements.md](vision-and-requirements.md) e na DEC-005. A Fase 9 começa por um ADR que o substitua |
| Quantos saltos permitir | Planejar, implementar e revisar já usam dois. Cada devolução soma dois |
| O que conta como ciclo | A revisão precisa voltar para uma ferramenta que já participou. O bloqueio deve olhar execução simultânea e saltos, não a simples repetição |
| Qual gatilho vem primeiro | No Claude Code e no Codex, o fim da sessão é inferido por inatividade, com espera de 2 a 15 minutos. O arquivo de plano é um sinal mais confiável |
| Versionar os pacotes ou não | `.agent-control/` costuma ir para o Git, e um pacote pode conter detalhes da tarefa |
| Antigravity como destino | É preciso confirmar se existe execução por linha de comando. A proposta inicial cobre `claude` e `codex` |

## Etapas

Cada uma cabe em um pull request para `staging`.

| Etapa | Entrega | Onde |
|---|---|---|
| 0 | ADR com as decisões acima | `docs/decisions/` |
| 1 | Tipos, transições, limites e testes unitários, sem processo nem interface | `src/core/domain/`, `src/core/ports/`, `src/core/use-cases/` |
| 2 | Próxima migração e leitura e escrita atômica do pacote | `src/infrastructure/persistence/`, `src/infrastructure/filesystem/` |
| 3 | Despacho para `claude` e `codex`: detecção no `PATH`, versão, limite de saída, tempo e cancelamento, testado com processos falsos | `src/adapters/` |
| 4 | Canais IPC e ligação da sessão de destino ao `handoffId` | `src/main/`, `src/preload/`, `src/shared/ipc/` |
| 5 | Regras, fila, tela de aprovação e aresta entre ferramentas no grafo, em `pt-BR` e `en-US` | `src/modules/` |
| 6 | Papel de revisão com devolução para quem implementou | todas as anteriores |

As opções de linha de comando de cada ferramenta mudam entre versões. Confirme com `--help` na etapa 3 em vez de fixá-las aqui.

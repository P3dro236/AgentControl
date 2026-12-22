# Agent Control — desenvolvimento

Esta é a branch `staging`, onde as mudanças se encontram antes de ir para a `main`. Este README é para quem vai mexer no código. Para conhecer, instalar e usar o aplicativo, veja o [README da `main`](https://github.com/P3dro236/AgentControl/blob/main/README.md).

O Agent Control é um aplicativo desktop local que mostra o que agentes de programação fazem. Ele lê os registros do Antigravity, do Claude Code e do Codex, converte tudo para um evento canônico e projeta o resultado em um grafo.

## Rodar

Requer Node.js 22.15 ou mais recente e Git. Não precisa de compilador C++ nem Rust.

```bash
git clone https://github.com/P3dro236/AgentControl.git
cd AgentControl
git switch staging
npm install
npm run dev
```

Antes de abrir um pull request:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

O fluxo completo está em [CONTRIBUTING.md](CONTRIBUTING.md). Os scripts de empacotamento e as variáveis de ambiente estão em [development-and-build.md](docs/operations/development-and-build.md).

**Usa um agente de IA?** [AGENTS.md](AGENTS.md) traz o contexto inicial: mapa do código, regras e padrão de escrita. O `CLAUDE.md` o importa para o Claude Code.

## Como funciona

```mermaid
flowchart LR
    H["Registros do Antigravity, Claude Code e Codex"] --> A["Adaptadores"]
    F["Arquivos do projeto"] --> O["Observador"]
    A --> E["Evento canônico"]
    O --> E
    E --> M["Máscara de segredos e deduplicação"]
    M --> D[("SQLite local")]
    D --> P["Projeção do grafo e do histórico"]
    P -->|IPC tipado| U["Interface React"]
```

| Quero mexer em | Comece por |
|---|---|
| Leitura de uma ferramenta | `src/adapters/harness/` e [adapters.md](docs/integrations/adapters.md) |
| Regras de negócio | `src/core/domain/` e `src/core/use-cases/` |
| Grafo | `src/core/domain/session-graph.ts` e `src/modules/graph/` |
| Banco | `src/infrastructure/persistence/` |
| Comunicação com a interface | `src/shared/ipc/`, `src/main/ipc-handlers.ts` e `src/preload/index.ts` |
| Telas | `src/modules/` e `src/app/styles/` |
| Traduções | `src/shared/i18n/` |

As decisões de arquitetura estão nos [ADRs](docs/README.md#decisões).

## Consumo por agente e loops

![Fluxograma com tokens e custo em cada agente e o painel Consumo com dois possíveis loops](docs/assets/screenshots/usage-loops.png)

O aplicativo mostra quantos tokens cada agente e cada passo gastaram e aponta trechos repetitivos, como o mesmo arquivo editado várias vezes com o mesmo erro. As imagens usam projetos e preços fictícios.

- O painel aberto no fluxograma mostra só aquela sessão. A aba **Consumo** mostra o total, por período e por projeto.
- O número em destaque são os tokens novos. O contexto relido do cache aparece à parte, porque cresce com o tamanho da conversa e não com o pedido.
- O consumo vem dos registros que as ferramentas já gravam. Sem esse dado, a sessão mostra "sem dado".
- O custo é sempre estimado e só aparece depois que você cadastra os preços em **Opções > Consumo e Loops**. O aplicativo não traz preços.
- Os limites dos loops são editáveis no mesmo lugar.

![Aba Consumo com o total de sete dias, um gráfico por dia e a divisão por ferramenta, modelo e projeto](docs/assets/screenshots/usage-total.png)

As regras estão no [ADR-0015](docs/decisions/ADR-0015-token-usage-and-loop-detection.md). O código começa em `src/core/domain/session-usage.ts` e `src/core/domain/loop-detection.ts`.

## O que falta fazer

### Boas primeiras contribuições

| Tarefa | Onde |
|---|---|
| Apagar o arquivo temporário quando o fechamento falhar na exportação | `src/infrastructure/filesystem/safe-export-writer.ts` |
| Cobrir symlinks e diretórios no observador de arquivos | `tests/node/file-observer.test.ts` |
| Cobrir entrada fechada e corte do buffer do terminal | `tests/node/skills-terminal-runner.test.ts` |
| Traduzir o resumo "Delegação: ..." quando o aplicativo está em inglês | `src/core/domain/session-graph.ts` |
| Revisar os textos em inglês | `src/shared/i18n/en-US.ts` |

### Frentes maiores

| Tarefa | Onde |
|---|---|
| Pacotes para Linux (`AppImage` e `.deb`) | `electron-builder.yml` |
| Verificação automática dos pull requests no Windows e no Linux | `.github/workflows/`, ainda não existe |
| Dividir o arquivo de canais IPC por domínio | `src/main/ipc-handlers.ts` |
| Isolar por completo o perfil usado em testes | `src/main/index.ts` e `src/main/bootstrap.ts` |
| Adaptador para outra ferramenta | [Criar um adaptador](docs/integrations/adapters.md#criar-um-adaptador) |
| Handoff entre ferramentas | [Próxima fase](#próxima-fase-ias-trabalhando-juntas) |

A lista completa está em [TODO.md](.agent-control/TODO.md).

## O que falta testar

- **Aplicativo empacotado no Linux:** caminhos, observador de arquivos, terminal, encerramento de processos e cofre de credenciais.
- **Codex com registros antigos:** o formato é suportado a partir de implementações de terceiros, sem execução real.
- **Claude Code:** interrupção, erros de API e resultados do modo de planejamento.
- **Versões novas das ferramentas:** o formato dos registros é interno a elas e pode mudar. As versões verificadas estão em [claude-code.md](docs/integrations/claude-code.md) e [codex.md](docs/integrations/codex.md).
- **Consumo e loops:** sessões reais e longas das três ferramentas, para ajustar os limites padrão.
- **Acessibilidade:** uso com leitor de tela.

Se algo falhar, abra uma [issue](https://github.com/P3dro236/AgentControl/issues) com o sistema, a versão da ferramenta e os passos. Não cole transcripts reais sem remover dados pessoais e chaves.

## Próxima fase: IAs trabalhando juntas

Hoje o aplicativo observa. A ideia da Fase 9 é ele também passar o trabalho de uma ferramenta para outra:

```mermaid
flowchart LR
    P["IA 1 planeja"] --> I["IA 2 implementa"]
    I --> R["IA 3 revisa"]
    R -->|correções| I
    R -->|aprovado| F["Concluído"]
```

**Nada disso está implementado.** O desenho, os riscos, as decisões em aberto e as etapas estão em [cross-harness-handoff.md](docs/product/cross-harness-handoff.md). O primeiro passo é um ADR, porque hoje o produto se compromete a não iniciar sessões. Se quiser discutir o desenho, comece por uma issue.

O restante do plano está no [roadmap](docs/product/roadmap.md).

## Licença

[MIT](LICENSE)

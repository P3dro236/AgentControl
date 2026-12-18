# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-18  
**Fase atual do roadmap:** **Pré-Fase 0** (Especificação inicial e memória operacional concluídas; pronto para iniciar a **Fase 0 — Fundação**).

> **Separação rigorosa:** a documentação em `docs/` descreve o produto **planejado**. Atualmente **nenhuma funcionalidade de software está implementada**.

## Inspeção Real do Repositório

- **Branch atual:** `main` (sincronizada com `origin/main` em `https://github.com/P3dro236/AgentControl.git`).
- **Último commit (HEAD):** `6841d61` — `docs: add docs/decisoes/ADR-0003-observabilidade-harness.md`.
- **Histórico Git existente:** 20 commits iniciais (`ed320e1` até `6841d61`), todos exclusivamente de criação do repositório e documentação Markdown.
- **Tags:** nenhuma.
- **Estrutura de arquivos antes desta sessão (19 arquivos):**
  - `README.md` (raiz)
  - `docs/README.md`
  - `docs/produto/`: `visao-e-requisitos.md`, `roadmap.md`, `pending.md`
  - `docs/arquitetura/`: `visao-geral.md`, `modelo-de-eventos.md`, `contexto-operacional.md`
  - `docs/integracoes/`: `adaptadores.md`, `antigravity.md`
  - `docs/dados/`: `persistencia-local.md`
  - `docs/seguranca/`: `privacidade.md`
  - `docs/interface/`: `experiencia-e-visualizacao.md`, `skills-e-editor.md`
  - `docs/operacao/`: `desenvolvimento-build.md`
  - `docs/testes/`: `estrategia.md`
  - `docs/decisoes/`: `ADR-0001-arquitetura-inicial.md`, `ADR-0002-memoria-markdown.md`, `ADR-0003-observabilidade-harness.md`
- **Código-fonte (`src/`):** inexistente (`0` arquivos).
- **Dependências e configurações (`package.json`, `tsconfig.json`, `.gitignore`, `LICENSE`, etc.):** inexistentes (`0` arquivos).
- **Scripts disponíveis:** nenhum (`package.json` ainda não existe).
- **Testes automatizados:** nenhum (`0` arquivos).

## O que Já Está Concluído

- Especificação inicial completa de produto, roadmap (Fases 0 a 8), pendências, arquitetura conceitual, modelo de eventos conceitual, estratégia de adaptadores/Antigravity, persistência, privacidade, diretrizes base de UI/skills, estratégia de testes e ADRs 0001–0003.
- Estrutura de memória operacional inicializada em `.agent-control/` (11 arquivos), mantida intencionalmente sem commit nesta sessão inicial (ver [DECISIONS.md](DECISIONS.md) — `DEC-008`).

## O que Ainda NÃO Foi Implementado

100% das entregas de software previstas em [docs/produto/roadmap.md](../docs/produto/roadmap.md):

- Fase 0 — Fundação (scaffold, runtime desktop, IPC, persistência/migrações, lint/typecheck/test/build).
- Fase 1 — Core de eventos (contrato, validação runtime, ingestão incremental, deduplicação, file watcher).
- Fase 2 — Integração Antigravity (investigação real, configuração assistida, perfis, fixtures anonimizadas, E2E).
- Fase 3 — Fluxograma (grafo, mensagens direcionais, ferramentas, painel lateral, layouts, diffs).
- Fase 4 — Memória (estrutura local/central, onboarding, editor visual/Raw, validação de consistência).
- Fase 5 — Skills (biblioteca, editor estilo VS Code, CRUD, terminal real, conflitos, credential store).
- Fase 6 — IA (provedores/modelos, questionário adaptativo 3–10 perguntas, geração/edição com transparência).
- Fase 7 — Histórico e métricas (duração, falhas, comparação, relatórios, pesquisa/filtros, volume).
- Fase 8 — Expansão (Claude Code, Codex, polimento visual, acessibilidade, releases/instaladores).

## Contradições, Tensões e Lacunas Identificadas

Registradas diretamente da leitura dos documentos existentes, sem escolha arbitrária:

1. **Diffs de arquivos vs. ausência de cópias de conteúdo:** [README.md](../README.md) e [docs/produto/visao-e-requisitos.md](../docs/produto/visao-e-requisitos.md) preveem inspeção de diffs, enquanto [docs/dados/persistencia-local.md](../docs/dados/persistencia-local.md) orienta armazenar apenas metadados/hashes (*"evitar cópias indiscriminadas"*) e exige versões anterior e atual confiáveis. Falta definir a fonte das versões para diff (Git local, payload do harness ou cache seletivo).
2. **Captura com UI fechada vs. monólito sem serviço independente:** [docs/produto/visao-e-requisitos.md](../docs/produto/visao-e-requisitos.md) prevê captura contínua com a UI fechada conforme mecanismo local instalado, enquanto [docs/arquitetura/visao-geral.md](../docs/arquitetura/visao-geral.md) e [docs/integracoes/antigravity.md](../docs/integracoes/antigravity.md) condicionam isso a um mecanismo local confiável. Falta definir se haverá execução em segundo plano/bandeja ou se a continuidade virá do próprio harness escrevendo logs em disco com leitura incremental por cursor ao reabrir o app.
3. **Alocação do Credential Store no Roadmap (Fase 5 vs. Fase 6):** [docs/produto/roadmap.md](../docs/produto/roadmap.md) posiciona `Credential store` na **Fase 5 (Skills)**, enquanto [docs/dados/persistencia-local.md](../docs/dados/persistencia-local.md), [docs/seguranca/privacidade.md](../docs/seguranca/privacidade.md) e [docs/produto/visao-e-requisitos.md](../docs/produto/visao-e-requisitos.md) associam o Credential Store do SO ao armazenamento de chaves de API de provedores externos de IA (**Fase 6**).
4. **Aviso de consumo de tokens vs. não coleta de tokens:** [docs/integracoes/adaptadores.md](../docs/integracoes/adaptadores.md), [docs/integracoes/antigravity.md](../docs/integracoes/antigravity.md) e [ADR-0003](../docs/decisoes/ADR-0003-observabilidade-harness.md) exigem avisar que níveis mais verbosos podem aumentar o consumo de tokens no harness, enquanto [docs/arquitetura/modelo-de-eventos.md](../docs/arquitetura/modelo-de-eventos.md) define que tokens e custo estimado **não** são coletados. A fronteira é consistente, mas exige cuidado para não adicionar métricas de tokens indevidas.
5. **Template `.agent-control/` (9 vs. 11 arquivos):** [docs/arquitetura/contexto-operacional.md](../docs/arquitetura/contexto-operacional.md) lista 9 arquivos na estrutura inicial; a memória operacional deste repositório inclui também `AGENT_INSTRUCTIONS.md` e `IMPLEMENTATION_HISTORY.md` (11 arquivos). Definir na Fase 4 qual template o `Context Manager` gerará por padrão.
6. **Arquivos básicos ausentes na raiz:** ainda não existem `.gitignore` nem `LICENSE` (apesar de o projeto ser definido como open source e gratuito).

## Últimas Alterações Identificadas

- `2026-12-18`: criação dos 20 commits iniciais de documentação em `main` (`ed320e1..6841d61`).
- `2026-12-18`: inicialização da pasta `.agent-control/` (11 arquivos locais, ainda sem commit por regra da etapa inicial).

## Próxima Tarefa Recomendada

Iniciar a **Fase 0 — Fundação** ([docs/produto/roadmap.md](../docs/produto/roadmap.md)):

1. Ao abrir a primeira sessão de execução do projeto, registrar o commit inicial dedicado de `.agent-control/` (`docs: add operational memory structure`), ativando a regra obrigatória de commits incrementais.
2. Conduzir provas técnicas enxutas para escolher o **runtime desktop** multiplataforma (Windows/Linux + IPC seguro) e a **persistência local**, registrando novos ADRs em `docs/decisoes/`.
3. Criar `.gitignore` (e `LICENSE` após confirmação da licença), inicializar o scaffold **React + TypeScript** com estrutura modular e configurar `lint`, `typecheck`, `test` e `npm run build`.

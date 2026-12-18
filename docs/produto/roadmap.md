# Roadmap

Prioridade: validar funcionamento real antes de investir no acabamento visual.

## Fase 0 — Fundação
- [x] Scaffold React + TypeScript.
- [x] Escolher runtime desktop e comunicação segura UI/processo local.
- [x] Definir módulos, persistência e migrações.
- [x] Configurar lint, typecheck, testes e `npm run build`.
**Saída:** aplicativo inicia e compila localmente.

## Fase 1 — Core de eventos
- [x] Contrato canônico e validação runtime.
- [x] Ingestão incremental, deduplicação e persistência.
- [x] Registro de projetos/sessões.
- [x] File watcher.
**Saída:** eventos reais persistidos e consultáveis.

## Fase 2 — Antigravity
- [x] Investigar mecanismo de logs/configuração suportado.
- [x] Configuração assistida e autorização explícita.
- [x] Prompt/configuração para logs estruturados.
- [x] Níveis de detalhe e aviso sobre possível custo em tokens.
- [x] Sessões em andamento, quando tecnicamente possível.
- [x] Fixtures reais anonimizadas e teste ponta a ponta.
**Saída:** captura real, sem eventos inventados.

## Fase 3 — Fluxograma
- [ ] Grafo de agentes/subagentes.
- [ ] Mensagens direcionais de ida e volta.
- [ ] Nós auxiliares de ferramentas.
- [ ] Persistência visual após conclusão.
- [ ] Painel lateral de inspeção.
- [ ] Protótipos de múltiplos layouts selecionáveis.
- [ ] Canvas escurecido + histórico no estado vazio.
- [ ] Árvore de arquivos e diffs.
**Saída:** execução compreensível visualmente.

## Fase 4 — Memória
- [ ] Estrutura de diretórios local ou central.
- [ ] Contexto global e por projeto.
- [ ] Prompt de onboarding que analisa projeto existente.
- [ ] Harness confirma mudanças e escreve Markdown.
- [ ] Detecção dos arquivos mínimos.
- [ ] Editor visual/Raw e validação de consistência.
**Saída:** memória persistente usada por agentes.

## Fase 5 — Skills
- [ ] Biblioteca e escopos.
- [ ] Editor estilo VS Code, preview e Raw.
- [ ] CRUD, importação/exportação.
- [ ] Terminal real e `npx skills add`.
- [ ] Movimentação entre escopos e detecção de conflitos.
- [ ] Credential store.
**Saída:** skills administradas localmente.

## Fase 6 — IA
- [ ] Provedores/modelos configuráveis.
- [ ] Questionário adaptativo de 3–10 perguntas na criação.
- [ ] Geração Markdown com revisão.
- [ ] Edição assistida sem questionário.
- [ ] Mostrar escopo enviado ao provedor.
**Saída:** IA opcional para skills/documentos.

## Fase 7 — Histórico e métricas
- [ ] Duração, falhas e ferramentas.
- [ ] Comparação de execuções.
- [ ] Relatórios e planos de melhoria.
- [ ] Pesquisa, filtros e testes de volume.
**Saída:** histórico analítico.

## Fase 8 — Expansão
- [ ] Adaptadores Claude Code e Codex.
- [ ] Polimento visual, acessibilidade e movimento reduzido.
- [ ] Releases/instaladores Windows e Linux.
**Saída:** distribuição estável.

Não avançar por estética enquanto a captura e os contratos da fase anterior não forem demonstráveis.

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
- [x] Grafo de agentes/subagentes.
- [x] Mensagens direcionais de ida e volta.
- [x] Nós auxiliares de ferramentas.
- [x] Persistência visual após conclusão.
- [x] Painel lateral de inspeção.
- [x] Protótipos de múltiplos layouts selecionáveis.
- [x] Canvas escurecido + histórico no estado vazio.
- [x] Árvore de arquivos e diffs.
**Saída:** execução compreensível visualmente.

## Fase 4 — Memória
- [x] Estrutura de diretórios local ou central.
- [x] Contexto global e por projeto.
- [x] Prompt de onboarding que analisa projeto existente.
- [x] Harness confirma mudanças e escreve Markdown.
- [x] Detecção dos arquivos mínimos.
- [x] Editor visual/Raw e validação de consistência.
**Saída:** memória persistente usada por agentes.

## Fase 5 — Skills
- [x] Biblioteca e escopos.
- [x] Editor estilo VS Code, preview e Raw.
- [x] CRUD, importação/exportação.
- [x] Terminal real e `npx skills add`.
- [x] Movimentação entre escopos e detecção de conflitos.
- [x] Credential store.
**Saída:** skills administradas localmente.

## Fase 6 — IA
- [x] Provedores/modelos configuráveis.
- [x] Questionário adaptativo de 3–10 perguntas na criação.
- [x] Geração Markdown com revisão.
- [x] Edição assistida sem questionário.
- [x] Mostrar escopo enviado ao provedor.
**Saída:** IA opcional para skills/documentos.

## Fase 7 — Histórico e métricas
- [x] Duração, falhas e ferramentas.
- [x] Comparação de execuções.
- [x] Relatórios e planos de melhoria.
- [x] Pesquisa, filtros e testes de volume.
**Saída:** histórico analítico.

## Fase 8 — Expansão
- [x] Adaptadores Claude Code e Codex.
- [x] Captura em tempo real e máscara de segredos.
- [x] Interface em português e inglês.
- [x] Polimento de navegação, tipografia e estados da interface.
- [x] Instalador, ZIP e portátil para Windows x64.
- [x] Consumo de tokens por agente, custo estimado e detecção de loops.
- [ ] Validação e pacotes para Linux.
- [ ] Assinatura digital e primeira release publicada.
- [ ] Verificação automática de pull requests.
- [ ] Decidir a captura contínua com a interface fechada.
**Saída:** distribuição estável.

## Fase 9 — Handoff entre harnesses
Uma ferramenta planeja, outra implementa e outra revisa, com devolução quando necessário. Desenho, decisões em aberto e etapas em [cross-harness-handoff.md](cross-harness-handoff.md).
- [ ] ADR que revê o limite de não iniciar sessões.
- [ ] Domínio, estados e limites.
- [ ] Persistência e pacote em Markdown.
- [ ] Despacho para Claude Code e Codex.
- [ ] IPC e correlação de sessões.
- [ ] Regras, fila, aprovação e aresta no grafo.
- [ ] Revisão com devolução.
**Saída:** uma cadeia completa entre ferramentas diferentes, aprovada pela pessoa e visível no grafo.

Não avançar por estética enquanto a captura e os contratos da fase anterior não forem demonstráveis.

# TODO — Agent Control

Somente o que está aberto. O que já foi entregue está em [IMPLEMENTATION_HISTORY.md](IMPLEMENTATION_HISTORY.md), e a ordem das fases em [docs/product/roadmap.md](../docs/product/roadmap.md).

## Fase 8 — Expansão

- [ ] Validar o aplicativo empacotado e o smoke test no Linux: caminhos, watchers, terminal, encerramento de processos e cofre de credenciais.
- [ ] Adicionar alvos Linux em `electron-builder.yml` (`AppImage` e `.deb`).
- [ ] Assinar os executáveis do Windows.
- [ ] Publicar a primeira release.
- [ ] Verificar lint, typecheck, testes e build automaticamente em cada pull request, no Windows e no Linux.
- [ ] Conferir consumo e loops com sessões reais das três ferramentas e ajustar os limites padrão se houver alarmes falsos.
- [ ] Decidir a captura contínua com a interface fechada: bandeja ou apenas retomada por cursor.
- [ ] Correlacionar delegações quando a ferramenta não fornecer IDs.

## Fase 9 — Handoff entre harnesses

- [ ] Registrar o ADR que revê o limite "não iniciar sessões nem enviar tarefas" (DEC-020).
- [ ] Seguir as etapas de [cross-harness-orchestration-plan.md](../docs/product/cross-harness-orchestration-plan.md), começando pela etapa 0.

## Isolamento e diagnóstico

- [ ] Fazer `AGENT_CONTROL_DATA_DIR` isolar também o `userData` e a trava de instância (`src/main/index.ts`, `src/main/bootstrap.ts`).
- [ ] Permitir o smoke test no aplicativo empacotado (`src/main/index.ts`).

## Dívida técnica

- [ ] Traduzir o resumo "Delegação: ..." quando o aplicativo está em inglês (`src/core/domain/session-graph.ts`).
- [ ] Dividir `src/main/ipc-handlers.ts` por domínio. Tem mais de 3 mil linhas.
- [ ] Separar funções menores em `src/core/domain/session-graph.ts`.
- [ ] Remover o arquivo temporário quando `closeSync` falhar em `src/infrastructure/filesystem/safe-export-writer.ts`.
- [ ] Unificar o `index` de `rejected` em `src/infrastructure/filesystem/incremental-jsonl-ingestor.ts`: linha do arquivo ou posição no lote.

## Cobertura de testes

- [ ] Symlinks e diretórios em `tests/node/file-observer.test.ts` e `tests/node/project-files-inspector.test.ts`.
- [ ] Symlink de diretório na memória e troca de projeto durante salvar ou recarregar.
- [ ] `EPIPE` com stdin fechado e corte do buffer do terminal em `tests/node/skills-terminal-runner.test.ts`.
- [ ] Tempo esgotado, `cancelAll()` e cancelamento em voo do gateway de IA.
- [ ] Registros antigos do Codex e casos listados como não observados em [claude-code.md](../docs/integrations/claude-code.md) e [codex.md](../docs/integrations/codex.md).

## Fora do escopo atual

Ver [docs/product/pending.md](../docs/product/pending.md).

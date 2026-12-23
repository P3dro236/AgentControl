# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-22
**Versão:** 0.1.1
**Fase atual do roadmap:** Fase 8 (Expansão) em andamento. As fases 0 a 7 estão concluídas.

O detalhe de cada entrega está em [IMPLEMENTATION_HISTORY.md](IMPLEMENTATION_HISTORY.md). Este arquivo diz só o que vale hoje.

## O que existe

| Área | Estado | Referência |
|---|---|---|
| Runtime Electron, IPC tipado e isolado | Pronto | [ADR-0004](../docs/decisions/ADR-0004-desktop-runtime-and-ipc.md) |
| SQLite local, 6 migrações (`v1` a `v6`) | Pronto | [ADR-0005](../docs/decisions/ADR-0005-local-sqlite-persistence.md) |
| Captura do Antigravity por transcripts e hooks | Pronto | [ADR-0006](../docs/decisions/ADR-0006-antigravity-integration.md), [ADR-0014](../docs/decisions/ADR-0014-transcripts-as-primary-source-and-real-time-capture.md) |
| Captura do Claude Code e do Codex, somente leitura | Pronto | [ADR-0013](../docs/decisions/ADR-0013-passive-claude-code-and-codex-capture.md), [ADR-0014](../docs/decisions/ADR-0014-transcripts-as-primary-source-and-real-time-capture.md) |
| Máscara de segredos antes de gravar | Pronto | [privacy.md](../docs/security/privacy.md) |
| Fluxograma hierárquico e radial | Pronto | [ADR-0007](../docs/decisions/ADR-0007-graph-engine-and-layouts.md) |
| Árvore de arquivos e diffs pelo Git | Pronto | [ADR-0008](../docs/decisions/ADR-0008-file-tree-and-diffs.md) |
| Memória em Markdown e editor | Pronto | [ADR-0009](../docs/decisions/ADR-0009-operational-memory-editor-and-consistency.md) |
| Skills, terminal e cofre de credenciais | Pronto | [ADR-0010](../docs/decisions/ADR-0010-skills-library-terminal-and-credentials.md) |
| IA opcional com chave própria | Pronto | [ADR-0011](../docs/decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md) |
| Histórico, comparação e exportação | Pronto | [ADR-0012](../docs/decisions/ADR-0012-analytical-history-comparison-and-retention.md) |
| Consumo de tokens por agente e total por período, custo estimado e detecção de loops | Pronto | [ADR-0015](../docs/decisions/ADR-0015-token-usage-and-loop-detection.md) |
| Troca da pasta de um projeto sem perder o histórico | Pronto | [activity.md](logs/activity.md) |
| Interface em português e inglês, temas escuro e claro | Pronto | [DESIGN_SYSTEM.md](design/DESIGN_SYSTEM.md) |
| Instalador, ZIP e portátil para Windows x64 | Pronto, sem assinatura e sem release publicada | [development-and-build.md](../docs/operations/development-and-build.md) |
| Handoff entre harnesses | **Planejado, nada implementado** | [cross-harness-handoff.md](../docs/product/cross-harness-handoff.md) |

O preload expõe 71 canais de chamada e 1 de eventos (`src/shared/ipc/channels.ts`). As dependências de execução são só `react` e `react-dom`.

## Validação

- Em 2026-12-22, no Windows 11: lint, typecheck, testes e build sem erros. O teste de symlink do leitor de transcripts é pulado no Windows.
- No mesmo dia, o mantenedor testou o aplicativo empacotado e aprovou o resultado.
- O consumo e os loops foram conferidos com fixtures e com o aplicativo aberto no Linux, usando uma sessão fictícia. Falta conferir com sessões reais do dia a dia.
- Ainda não validado: aplicativo empacotado no Linux.

## Limites conhecidos

- Eventos gravados antes da máscara de segredos não são reescritos. Excluir a sessão os remove.
- Um banco migrado para `v6` não abre em versões anteriores do aplicativo.
- `AGENT_CONTROL_DATA_DIR` troca a pasta de dados, mas não isola o `userData` nem a trava de instância única.
- O modo smoke (`AGENT_CONTROL_SMOKE_TEST=1`) é ignorado no aplicativo empacotado.
- Uma resposta do Claude Code que demora mais de 2 minutos depois de uma ferramenta aparece como concluída até a próxima ferramenta ou até o fim do turno. Vale também para subagentes, e então o pai parado pode ser encerrado junto.
- Ciclos de captura lentos, com falha ou retomados após pausa ficam em `capture.log`, na pasta de dados, sem conteúdo nem caminhos.
- Limites por ferramenta: [claude-code.md](../docs/integrations/claude-code.md), [codex.md](../docs/integrations/codex.md) e [antigravity.md](../docs/integrations/antigravity.md).

## Próximos passos

Ver [TODO.md](TODO.md) e [roadmap.md](../docs/product/roadmap.md).

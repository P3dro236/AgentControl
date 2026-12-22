# Estado Atual do Projeto — Agent Control

**Última atualização:** 2026-12-22
**Versão:** 0.1.1
**Fase atual do roadmap:** Fase 8 (Expansão) em andamento. As fases 0 a 7 estão concluídas.

O detalhe de cada entrega está em [IMPLEMENTATION_HISTORY.md](IMPLEMENTATION_HISTORY.md). Este arquivo diz só o que vale hoje.

## O que existe

| Área | Estado | Referência |
|---|---|---|
| Runtime Electron, IPC tipado e isolado | Pronto | [ADR-0004](../docs/decisoes/ADR-0004-runtime-desktop-e-ipc.md) |
| SQLite local, 5 migrações (`v1` a `v5`) | Pronto | [ADR-0005](../docs/decisoes/ADR-0005-persistencia-sqlite-local.md) |
| Captura do Antigravity por transcripts e hooks | Pronto | [ADR-0006](../docs/decisoes/ADR-0006-integracao-antigravity.md), [ADR-0014](../docs/decisoes/ADR-0014-transcripts-como-fonte-principal-e-captura-em-tempo-real.md) |
| Captura do Claude Code e do Codex, somente leitura | Pronto | [ADR-0013](../docs/decisoes/ADR-0013-captura-passiva-claude-code-e-codex.md), [ADR-0014](../docs/decisoes/ADR-0014-transcripts-como-fonte-principal-e-captura-em-tempo-real.md) |
| Máscara de segredos antes de gravar | Pronto | [privacidade.md](../docs/seguranca/privacidade.md) |
| Fluxograma hierárquico e radial | Pronto | [ADR-0007](../docs/decisoes/ADR-0007-motor-de-grafo-e-layouts.md) |
| Árvore de arquivos e diffs pelo Git | Pronto | [ADR-0008](../docs/decisoes/ADR-0008-arvore-de-arquivos-e-diffs.md) |
| Memória em Markdown e editor | Pronto | [ADR-0009](../docs/decisoes/ADR-0009-memoria-operacional-editor-e-consistencia.md) |
| Skills, terminal e cofre de credenciais | Pronto | [ADR-0010](../docs/decisoes/ADR-0010-biblioteca-de-skills-terminal-e-credenciais.md) |
| IA opcional com chave própria | Pronto | [ADR-0011](../docs/decisoes/ADR-0011-gateway-de-ia-questionario-e-transparencia.md) |
| Histórico, comparação e exportação | Pronto | [ADR-0012](../docs/decisoes/ADR-0012-historico-analitico-comparacao-e-retencao.md) |
| Troca da pasta de um projeto sem perder o histórico | Pronto | [activity.md](logs/activity.md) |
| Interface em português e inglês, temas escuro e claro | Pronto | [DESIGN_SYSTEM.md](design/DESIGN_SYSTEM.md) |
| Instalador, ZIP e portátil para Windows x64 | Pronto, sem assinatura e sem release publicada | [desenvolvimento-build.md](../docs/operacao/desenvolvimento-build.md) |
| Handoff entre harnesses | **Planejado, nada implementado** | [handoff-entre-harnesses.md](../docs/produto/handoff-entre-harnesses.md) |

O preload expõe 68 canais de chamada e 1 de eventos (`src/shared/ipc/channels.ts`). As dependências de execução são só `react` e `react-dom`.

## Validação

- Em 2026-12-22, no Windows 11: lint, typecheck, testes e build sem erros. O teste de symlink do leitor de transcripts é pulado no Windows.
- No mesmo dia, o mantenedor testou o aplicativo empacotado e aprovou o resultado.
- Ainda não validado: aplicativo empacotado no Linux.

## Limites conhecidos

- Eventos gravados antes da máscara de segredos não são reescritos. Excluir a sessão os remove.
- Um banco migrado para `v5` não abre em versões anteriores do aplicativo.
- `AGENT_CONTROL_DATA_DIR` troca a pasta de dados, mas não isola o `userData` nem a trava de instância única.
- O modo smoke (`AGENT_CONTROL_SMOKE_TEST=1`) é ignorado no aplicativo empacotado.
- Limites por ferramenta: [claude-code.md](../docs/integracoes/claude-code.md), [codex.md](../docs/integracoes/codex.md) e [antigravity.md](../docs/integracoes/antigravity.md).

## Próximos passos

Ver [TODO.md](TODO.md) e [roadmap.md](../docs/produto/roadmap.md).

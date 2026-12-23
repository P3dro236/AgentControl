# Documentação do Agent Control

Mapa da documentação do produto. Para começar, leia [AGENTS.md](../AGENTS.md) e [CONTRIBUTING.md](../CONTRIBUTING.md). Esta documentação é a referência para implementação; requisitos descritos como planejados não devem ser apresentados como funcionalidades já existentes.

## Produto
- [Visão e requisitos](product/vision-and-requirements.md)
- [Roadmap](product/roadmap.md)
- [Handoff entre harnesses (planejado)](product/cross-harness-handoff.md)
- [Plano de execução do orquestrador entre harnesses (planejado)](product/cross-harness-orchestration-plan.md)
- [Pendências e itens adiados](product/pending.md)

## Arquitetura
- [Visão geral](architecture/overview.md)
- [Modelo canônico de eventos](architecture/event-model.md)
- [Memória operacional](architecture/operational-context.md)

## Integrações
- [Estratégia de adaptadores](integrations/adapters.md)
- [Antigravity](integrations/antigravity.md)
- [Claude Code](integrations/claude-code.md)
- [Codex](integrations/codex.md)

## Dados e segurança
- [Persistência local](data/local-persistence.md)
- [Privacidade e limites de confiança](security/privacy.md)

## Interface
- [Experiência e visualização](interface/experience-and-visualization.md)
- [Skills e editor](interface/skills-and-editor.md)

## Engenharia
- [Desenvolvimento e build](operations/development-and-build.md)
- [Estratégia de testes](testing/strategy.md)
- [Medições de abertura no Windows](testing/startup-audit.md)

## Decisões
- [ADR-0001 — Arquitetura inicial](decisions/ADR-0001-initial-architecture.md)
- [ADR-0002 — Memória Markdown](decisions/ADR-0002-markdown-memory.md)
- [ADR-0003 — Observabilidade via harness](decisions/ADR-0003-harness-observability.md)
- [ADR-0004 — Runtime desktop e IPC seguro](decisions/ADR-0004-desktop-runtime-and-ipc.md)
- [ADR-0005 — Persistência local em SQLite](decisions/ADR-0005-local-sqlite-persistence.md)
- [ADR-0006 — Integração Antigravity (hooks e transcripts)](decisions/ADR-0006-antigravity-integration.md)
- [ADR-0007 — Motor de grafo e layouts selecionáveis](decisions/ADR-0007-graph-engine-and-layouts.md)
- [ADR-0008 — Árvore de arquivos e diffs honestos](decisions/ADR-0008-file-tree-and-diffs.md)
- [ADR-0009 — Memória operacional, editor Markdown e consistência](decisions/ADR-0009-operational-memory-editor-and-consistency.md)
- [ADR-0010 — Biblioteca de skills, terminal real e Credential Store](decisions/ADR-0010-skills-library-terminal-and-credentials.md)
- [ADR-0011 — Gateway de IA, questionário adaptativo e transparência de escopo](decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md)
- [ADR-0012 — Histórico analítico, comparação de execuções e retenção](decisions/ADR-0012-analytical-history-comparison-and-retention.md)
- [ADR-0013 — Captura passiva de Claude Code e Codex](decisions/ADR-0013-passive-claude-code-and-codex-capture.md)
- [ADR-0014 — Transcripts como fonte principal e captura em tempo real](decisions/ADR-0014-transcripts-as-primary-source-and-real-time-capture.md)
- [ADR-0015 — Consumo de tokens por agente e detecção de loops](decisions/ADR-0015-token-usage-and-loop-detection.md)

### Manutenção
Atualize o documento temático junto com mudanças de comportamento/contrato. Registre decisões estruturais em ADRs. Mantenha adiamentos em `product/pending.md`. Não documente como implementado algo que ainda está apenas especificado.

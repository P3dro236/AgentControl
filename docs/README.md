# Documentação do Agent Control

Mapa da documentação do produto. Para começar, leia [AGENTS.md](../AGENTS.md) e [CONTRIBUTING.md](../CONTRIBUTING.md). Esta documentação é a referência para implementação; requisitos descritos como planejados não devem ser apresentados como funcionalidades já existentes.

## Produto
- [Visão e requisitos](produto/visao-e-requisitos.md)
- [Roadmap](produto/roadmap.md)
- [Handoff entre harnesses (planejado)](produto/handoff-entre-harnesses.md)
- [Pendências e itens adiados](produto/pending.md)

## Arquitetura
- [Visão geral](arquitetura/visao-geral.md)
- [Modelo canônico de eventos](arquitetura/modelo-de-eventos.md)
- [Memória operacional](arquitetura/contexto-operacional.md)

## Integrações
- [Estratégia de adaptadores](integracoes/adaptadores.md)
- [Antigravity](integracoes/antigravity.md)
- [Claude Code](integracoes/claude-code.md)
- [Codex](integracoes/codex.md)

## Dados e segurança
- [Persistência local](dados/persistencia-local.md)
- [Privacidade e limites de confiança](seguranca/privacidade.md)

## Interface
- [Experiência e visualização](interface/experiencia-e-visualizacao.md)
- [Skills e editor](interface/skills-e-editor.md)

## Engenharia
- [Desenvolvimento e build](operacao/desenvolvimento-build.md)
- [Estratégia de testes](testes/estrategia.md)
- [Medições de abertura no Windows](testes/auditoria-startup.md)

## Decisões
- [ADR-0001 — Arquitetura inicial](decisoes/ADR-0001-arquitetura-inicial.md)
- [ADR-0002 — Memória Markdown](decisoes/ADR-0002-memoria-markdown.md)
- [ADR-0003 — Observabilidade via harness](decisoes/ADR-0003-observabilidade-harness.md)
- [ADR-0004 — Runtime desktop e IPC seguro](decisoes/ADR-0004-runtime-desktop-e-ipc.md)
- [ADR-0005 — Persistência local em SQLite](decisoes/ADR-0005-persistencia-sqlite-local.md)
- [ADR-0006 — Integração Antigravity (hooks e transcripts)](decisoes/ADR-0006-integracao-antigravity.md)
- [ADR-0007 — Motor de grafo e layouts selecionáveis](decisoes/ADR-0007-motor-de-grafo-e-layouts.md)
- [ADR-0008 — Árvore de arquivos e diffs honestos](decisoes/ADR-0008-arvore-de-arquivos-e-diffs.md)
- [ADR-0009 — Memória operacional, editor Markdown e consistência](decisoes/ADR-0009-memoria-operacional-editor-e-consistencia.md)
- [ADR-0010 — Biblioteca de skills, terminal real e Credential Store](decisoes/ADR-0010-biblioteca-de-skills-terminal-e-credenciais.md)
- [ADR-0011 — Gateway de IA, questionário adaptativo e transparência de escopo](decisoes/ADR-0011-gateway-de-ia-questionario-e-transparencia.md)
- [ADR-0012 — Histórico analítico, comparação de execuções e retenção](decisoes/ADR-0012-historico-analitico-comparacao-e-retencao.md)
- [ADR-0013 — Captura passiva de Claude Code e Codex](decisoes/ADR-0013-captura-passiva-claude-code-e-codex.md)
- [ADR-0014 — Transcripts como fonte principal e captura em tempo real](decisoes/ADR-0014-transcripts-como-fonte-principal-e-captura-em-tempo-real.md)

### Manutenção
Atualize o documento temático junto com mudanças de comportamento/contrato. Registre decisões estruturais em ADRs. Mantenha adiamentos em `produto/pending.md`. Não documente como implementado algo que ainda está apenas especificado.

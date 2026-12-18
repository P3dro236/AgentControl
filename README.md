# Agent Control

Aplicativo desktop, local e open source para observar agentes de programação, visualizar fluxos entre agentes e ferramentas, manter memória operacional em Markdown e gerenciar skills.

> **Estado:** Fase 1 (Core de eventos) concluída. O aplicativo desktop compila e inicia localmente com contrato canônico (`CanonicalEvent`), validação runtime, filtro de privacidade, deduplicação determinística, migrações SQLite `v1 → v2` (`projects`, `sessions`, `events`, `ingestion_cursors`), ingestão JSONL incremental por cursor, file watcher local e painel de consulta de eventos persistidos. A integração com o **Antigravity** começa na Fase 2 ([docs/produto/roadmap.md](docs/produto/roadmap.md)).

## Objetivos
- Monitorar harnesses locais, começando pelo Antigravity.
- Visualizar agentes/subagentes, mensagens enviadas e respostas recebidas em fluxogramas dinâmicos.
- Inspecionar ferramentas, arquivos modificados e diffs.
- Preservar histórico e comparar execuções.
- Manter contexto global e por projeto em Markdown.
- Gerenciar skills globais e específicas de projetos.
- Operar sem backend, conta, telemetria ou sincronização.

## Stack e princípios
React + TypeScript; monólito modular; Windows e Linux; local-first; adaptadores específicos por harness; sem eventos inventados. Monitoramento offline. Geração assistida por IA usa chave do usuário e envia o conteúdo selecionado ao provedor externo.

## Começar
Requer Node.js `>= 22.12.0` (sem necessidade de Rust ou compilador C++).

```bash
git clone https://github.com/P3dro236/AgentControl.git
cd AgentControl
npm install
npm run dev
```

Scripts disponíveis:
- `npm run dev` — inicia o aplicativo em modo de desenvolvimento (`electron-vite dev`).
- `npm run typecheck` — verifica tipagem com isolamento entre `tsconfig.node.json` e `tsconfig.web.json`.
- `npm run lint` — executa lint e checagem de formatação com Biome.
- `npm run format` — formata o código com Biome.
- `npm run test` — executa os testes automatizados com Vitest.
- `npm run build` — gera o build de produção em `out/` (`main`, `preload` e `renderer`).

## Documentação
Consulte [docs/README.md](docs/README.md) para visão, requisitos, arquitetura, integrações, dados, segurança, interface, testes, roadmap e ADRs.

## Privacidade
Histórico e arquivos permanecem locais. A exceção é a chamada opcional a provedores de IA configurados pelo usuário. Consulte [docs/seguranca/privacidade.md](docs/seguranca/privacidade.md).

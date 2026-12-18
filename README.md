# Agent Control

Aplicativo desktop, local e open source para observar agentes de programação, visualizar fluxos entre agentes e ferramentas, manter memória operacional em Markdown e gerenciar skills.

> **Estado:** Fase 4 (Memória) concluída. O aplicativo desktop compila e inicia localmente com contrato canônico (`CanonicalEvent`), migrações SQLite `v1 → v3` (`projects`, `app_preferences`, `sessions`, `events`, `ingestion_cursors`, `project_integrations`), ingestão incremental, file watcher local, adaptador **Antigravity** (Lifecycle Hooks + `transcript.jsonl`, autorização explícita e perfis `Essencial`/`Detalhado`/`Diagnóstico`), **fluxograma visual interativo** (3 layouts selecionáveis: Hierárquico, Raias Temporais e Radial; painel lateral de inspeção; canvas escurecido no estado vazio; persistência pós-conclusão sem replay animado), **árvore de arquivos com diffs honestos via Git `HEAD`** e **memória operacional em Markdown** (escopo global em `<dataDir>/memory/global/` e por projeto em `.agent-control/` ou pasta central `<dataDir>/memory/projects/<projectId>/`, prompt de onboarding sem criar arquivos `.md` fictícios, detecção dos 7 arquivos mínimos + 4 complementares, editor estilo VS Code com modo Visual por padrão, modo Raw no menu `⋯` e cópia sempre em Markdown bruto, diagnóstico de consistência somente leitura e 22 canais IPC seguros). A biblioteca de skills entra na Fase 5 ([docs/produto/roadmap.md](docs/produto/roadmap.md)).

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

# Agent Control

Aplicativo desktop, local e open source para observar agentes de programação, visualizar fluxos entre agentes e ferramentas, manter memória operacional em Markdown e gerenciar skills.

> **Estado:** Fase 7 (Histórico e métricas) concluída. O aplicativo desktop compila e inicia localmente com todos os 12 módulos arquiteturais ativos: contrato canônico (`CanonicalEvent`), migrações SQLite `v1 → v3`, ingestão incremental, file watcher local, adaptador **Antigravity** (Lifecycle Hooks + `transcript.jsonl`, autorização explícita e perfis `Essencial`/`Detalhado`/`Diagnóstico`), **fluxograma visual interativo** (3 layouts selecionáveis), **árvore de arquivos com diffs honestos via Git `HEAD`**, **memória operacional em Markdown** (global/projeto, onboarding sem inventar `.md`, consistência somente leitura), **biblioteca de skills em Markdown** (escopo global `<dataDir>/skills/global/` e projeto `<project.rootPath>/.agents/skills/`, 10 categorias padrão + personalizadas e descoberta compatível com `npx skills add`, editor estilo VS Code Visual/Raw compartilhado com cópia sempre em Markdown bruto, CRUD, importação/exportação via diálogos nativos, cópia/movimentação entre escopos com detecção de conflitos, **terminal real** com confirmação explícita e streaming IPC), **Credential Store nativo do SO** via `electron.safeStorage` (IPC write-only, apenas referências em `app_preferences`), **camada opcional de IA** (`HttpAiGateway` no processo principal via `fetch` nativo, allowlist fixa HTTPS para Google Gemini `v1/interactions` com `store: false`, OpenAI e Anthropic, transparência obrigatória do escopo e payload textual exato com `confirmed: true` e cancelamento via `AbortController`, assistente de criação de skills com questionário adaptativo de 3–10 perguntas e edição assistida por diff unificado sem questionário para skills e documentos de memória) e **histórico analítico e métricas** (duração, falhas e ferramentas sem tokens/custo nem métricas de skills, comparação de execuções lado a lado com deltas e tabela por ferramenta, relatórios Markdown e planos de melhoria baseados em evidências, pesquisa paginada de eventos, filtros, testes de volume com 12.300 eventos / 60 sessões, retenção indefinida por padrão, tamanho em disco do SQLite, exportação local atômica `.md`/`.json` e exclusão explícita de sessões com confirmação). Total de 53 canais IPC invoke + 1 canal push (`54` métodos no bridge). Expansão (Claude Code, Codex, polimento e releases) entra na Fase 8 ([docs/produto/roadmap.md](docs/produto/roadmap.md)).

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

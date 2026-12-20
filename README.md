<div align="center">
  <img src="build/icon.png" alt="Ícone do Agent Control" width="112" height="112" />
  <h1>Agent Control</h1>
  <p>
    <strong>Observabilidade local-first para agentes de programação.</strong><br />
    Visualize delegações multiagente em grafo, audite diffs reais via Git, organize memória operacional em Markdown, gerencie skills e compare execuções — tudo em um app desktop open source, offline e sem telemetria.
  </p>
  <p>
    <a href="#telas-do-aplicativo">Telas</a> ·
    <a href="#criação-de-skills-a-partir-de-perguntas">Skills com IA</a> ·
    <a href="#o-que-o-app-faz">Funcionalidades</a> ·
    <a href="#como-executar">Começar</a> ·
    <a href="#contribuindo">Contribuindo</a> ·
    <a href="#arquitetura-e-privacidade">Arquitetura</a> ·
    <a href="#licença">Licença MIT</a>
  </p>
</div>

> **Projeto open source aberto a contribuições:** o Agent Control é livre sob a [Licença MIT](LICENSE) e **está aberto a alterações, sugestões, correções e Pull Requests de outras pessoas**. Veja como participar na seção [Contribuindo](#contribuindo).

<p align="center">
  <img src="docs/assets/screenshots/graph-dark.png" alt="Agent Control — Fluxograma multiagente no modo escuro com inspetor lateral do agente" />
</p>

---

## Por que o Agent Control existe?

Fluxos com agentes e subagentes de código (incluindo swarms) facilmente viram uma caixa-preta: você vê o resultado final no editor, mas perde clareza sobre quem delegou o quê, quais comandos falharam antes de passar, quais arquivos realmente mudaram e qual contexto operacional está guiando a sessão.

O **Agent Control** traz transparência total direto na sua máquina:

- **Sem backend, sem conta e sem nuvem:** eventos, banco SQLite, memória e skills permanecem locais.
- **Sem eventos inventados:** cada dado exibido vem de hooks, transcripts ou Git reais — quando algo está incompleto, o app sinaliza explicitamente.
- **Feito para uso diário de devs:** interface mineral focada em leitura rápida (modos Escuro e Claro), atalhos de teclado e empacotamento desktop simples.

---

## Telas do aplicativo

*Capturas reais da interface executada com um projeto demonstrativo fictício (`forge-api`).*

### Modo Claro Mineral e Mensagens Separadas (`Recebidas` / `Enviadas`)
Alternância instantânea entre **Escuro (obsidiana mineral)** e **Claro (calcário quente)** com contraste WCAG AA, barras laterais redimensionáveis, fundo de mapa recessivo e inspetor enxuto com ferramentas agrupadas e mensagens separadas por direção.

![Modo claro mineral com grafo de sessão e aba Recebidas](docs/assets/screenshots/graph-light.png)

### Árvore de Arquivos e Diffs Honestos via Git `HEAD`
Separa alterações atribuídas pelo harness das mudanças detectadas no filesystem e exibe diffs unificados reais contra o `HEAD` do Git (com suporte a arquivos novos não rastreados, removidos, binários e fallback de último commit).

![Árvore de arquivos e diff unificado do arquivo jwt-middleware.ts](docs/assets/screenshots/files-diff.png)

### Memória Operacional em Markdown
Editor estilo VS Code (modos **Visual** e **Raw**) para manter documentação viva global ou por projeto (`.agent-control/`), com onboarding sem inventar arquivos falsos, validação somente leitura de consistência e edição opcional assistida por IA via diff.

![Editor Visual de Memória Operacional exibindo ARCHITECTURE.md](docs/assets/screenshots/memory-editor.png)

### Histórico Analítico e Métricas Locais
Acompanhe duração, taxa de falhas, uso por ferramenta, comparação lado a lado entre execuções, pesquisa paginada de eventos, planos de melhoria em Markdown e backup local atômico (`.md` e `.json`).

![Painel de Histórico e Métricas com KPIs e barras por ferramenta](docs/assets/screenshots/history-metrics.png)

---

## Criação de Skills a partir de perguntas

Em vez de escrever instruções longas do zero (ou gerar um `SKILL.md` genérico), o Agent Control inclui um **assistente guiado em 3 etapas** para criar skills sob medida para o seu projeto ou escopo global (`.agents/skills/`):

1. **Descrição e escopo:** você explica o objetivo da skill em poucas linhas e escolhe se ela será do projeto ou global.
2. **Questionário adaptativo (3 a 10 perguntas):** usando a sua chave de IA (Gemini, OpenAI ou Anthropic) — **sempre após exibir o escopo e o payload exato para confirmação** — o app gera perguntas específicas para eliminar ambiguidades (diretórios alvo, regras obrigatórias, comandos de validação e critérios de bloqueio).

![Assistente de criação de skill — Etapa 2: Questionário adaptativo preenchido](docs/assets/screenshots/skills-ai-questions.png)

3. **Revisão e gravação:** a partir das suas respostas, o app classifica a categoria, sugere o slug e monta o `SKILL.md` completo com prévia **Visual** e **Raw** para revisão antes de salvar em disco.

![Assistente de criação de skill — Etapa 3: Revisão visual da skill gerada](docs/assets/screenshots/skills-ai-review.png)

---

## O que o app faz

| Área | Recursos implementados |
|---|---|
| **Observabilidade e Harness** | Contrato canônico `CanonicalEvent`, ingestão incremental, *file watcher* não bloqueante e integração **Antigravity** (Lifecycle Hooks + `transcript.jsonl`) com autorização explícita, prévia de arquivos e perfis `Essencial`, `Detalhado` e `Diagnóstico`. Escopo por turno de prompt, rastreamento de espera de subagentes/swarms e reconciliação de sessões inativas. |
| **Fluxograma Interativo** | Layouts **Hierárquico** (com quebra balanceada para muitos agentes) e **Radial**; arrasto livre com colisão e inércia local; pan com momento (`Espaço + arrastar` ou botão do meio); zoom logarítmico ancorado no cursor; LOD compacto e hibernação em repouso (`0 rAF`). |
| **Inspetor do Agente** | Painel lateral redimensionável com abas dinâmicas (`Recebidas`, `Enviadas`, `Ferramentas`, `Arquivos`) que ocultam seções vazias, ferramentas agrupadas e recolhíveis com um clique por chamada e abertura direta do diff ao clicar em um arquivo. |
| **Arquivos e Diffs** | Árvore do projeto sob demanda e diff unificado via Git `HEAD` sem shell (`execFile` assíncrono), tratando arquivos novos, removidos, grandes, binários e diferenças de capitalização no Windows. |
| **Memória em Markdown** | Escopo **global** e **por projeto** (local em `.agent-control/` ou central), editor Visual/Raw com abas, Undo/Redo (100 níveis), cópia sempre em Markdown bruto e checagem somente leitura de consistência. |
| **Skills, Terminal e Credenciais** | Biblioteca global e por projeto (`.agents/skills/`), 10 categorias padrão + personalizadas, compatível com `npx skills add`, terminal real com confirmação explícita e streaming IPC, e **Credential Store nativo do SO** (`electron.safeStorage`, canais *write-only*). |
| **IA Opcional (BYOK)** | Gateway HTTP no processo principal para **Google Gemini**, **OpenAI** e **Anthropic** com filtro unificado de modelos textuais, transparência obrigatória do payload literal antes do envio, criação guiada de skills (questionário adaptativo) e edição assistida por diff unificado. |
| **Histórico e Retenção** | Métricas de duração, falhas e ferramentas (sem coleta de tokens/custo), comparação A vs. B, pesquisa paginada, exportação local atômica (`.md`/`.json`), tamanho do SQLite em disco e exclusão explícita com confirmação. |

---

## Como executar

### Pré-requisitos
- **Node.js `>= 22.12.0`** *(sem necessidade de Rust ou compilador C++ — usa `node:sqlite` nativo).*
- **Git** no `PATH` (usado pela aba de diffs).

### Rodar em desenvolvimento

```bash
git clone https://github.com/P3dro236/AgentControl.git
cd AgentControl
npm install
npm run dev
```

### Gerar executável portátil para Windows (`.exe` standalone)

```bash
npm run dist:portable
```

O comando gera `release/AgentControl-0.1.0-portable.exe` (arquivo único x64 com `asar`, `electronFuses` de hardening e ícone embutido, sem instalador).

### Scripts disponíveis

| Comando | O que faz |
|---|---|
| `npm run dev` | Inicia o app em modo desenvolvimento (`electron-vite dev`) |
| `npm run typecheck` | Checa tipagem isolada (`tsconfig.node.json` e `tsconfig.web.json`) |
| `npm run lint` | Executa lint e verificação de formatação com Biome |
| `npm run format` | Formata o código com Biome |
| `npm run test` | Executa a suíte automatizada com Vitest (**36 suítes / 249 testes**) |
| `npm run build` | Compila `main`, `preload` e `renderer` em `out/` |
| `npm run dist:portable` | Gera o build de produção e empacota o `.exe` portátil Windows |

---

## Arquitetura e privacidade

- **Stack:** Electron + React 19 + TypeScript + SQLite nativo (`node:sqlite`), organizado em monólito modular (`src/core`, `src/adapters`, `src/infrastructure`, `src/main`, `src/preload`, `src/app`, `src/modules`).
- **Persistência:** banco local SQLite com **4 migrações** (`v1`–`v4`) e índices de consulta; nenhuma dependência nativa externa.
- **Segurança Electron:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, CSP estrita em produção, **55 canais IPC `invoke` + 1 canal `push`** (`56` no bridge), bloqueio de symlinks/path traversal (`O_NOFOLLOW`/`O_EXCL`), escritas atômicas e `electronFuses` aplicados no empacotamento.
- **Privacidade:** monitoramento 100% offline. A única comunicação externa possível é a chamada opcional a provedores de IA configurados com a **sua** chave, sempre após confirmação explícita do conteúdo literal enviado. Consulte [docs/seguranca/privacidade.md](docs/seguranca/privacidade.md).

Toda a documentação técnica, arquitetura e ADRs (`ADR-0001` a `ADR-0012`) estão indexadas em [docs/README.md](docs/README.md).

---

## Roadmap

Os 12 módulos centrais (Fases 0 a 7) estão ativos e testados. Próximas frentes da **Fase 8**:

- [ ] Adaptadores para **Claude Code** e **Codex** (hoje apenas Antigravity).
- [ ] Validação completa, smoke test e empacotamento em **Linux** (hoje validado em Windows).
- [ ] Assinatura digital (Code Signing) para releases sem aviso do SmartScreen.
- [ ] Modo de captura contínua com a interface fechada e melhorias de correlação de delegação.

Consulte [docs/produto/roadmap.md](docs/produto/roadmap.md) para detalhes.

---

## Contribuindo

O **Agent Control** é um projeto open source e **está aberto a alterações de outras pessoas** — seja corrigindo um bug, melhorando a acessibilidade, criando um novo adaptador de harness, validando no Linux ou refinando a documentação.

### Como contribuir

1. **Abra uma Issue ou discussão** antes de mudanças grandes de arquitetura para alinharmos a direção (para correções pequenas e melhorias de documentação, pode ir direto para o PR).
2. **Faça um fork** do repositório e crie uma branch a partir de `staging` (ou `main` para docs/hotfixes):
   ```bash
   git checkout -b feat/minha-melhoria
   ```
3. **Respeite o padrão do repositório:**
   - Commits no padrão [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`).
   - Preserve a regra local-first (sem telemetria, sem eventos inventados, sem expor segredos no renderer).
4. **Valide antes de abrir o Pull Request:**
   ```bash
   npm run lint
   npm run typecheck
   npm run test
   npm run build
   ```
5. **Abra o Pull Request** descrevendo o problema resolvido, como testar e (para mudanças visuais) um print antes/depois.

### Boas áreas para começar
- Novos adaptadores seguindo `HarnessAdapterPort` em `src/adapters/harness/`.
- Testes e empacotamento em **Linux** (`AppImage` / `.deb`).
- Melhorias de usabilidade, acessibilidade por teclado e tradução/documentação.

---

## Licença

Distribuído sob a **Licença MIT**. Consulte o arquivo [LICENSE](LICENSE) ou o texto completo abaixo:

```text
MIT License

Copyright (c) 2026 Pedro Henrique Gonçalves

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

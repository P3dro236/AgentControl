# Agent Control

**Observabilidade local-first para agentes de programação.**  
Veja exatamente o que seus agentes estão fazendo — delegações, subagentes, ferramentas, diffs, memória em Markdown, skills e histórico — em um aplicativo desktop rápido, open source e sem nuvem.

Sem backend. Sem conta. Sem telemetria. Seus dados ficam na sua máquina.

---

## Por que usar o Agent Control?

Trabalhar com agentes de código e fluxos multiagente (incluindo swarms) costuma virar uma caixa-preta: você vê o resultado final, mas perde visibilidade sobre quem delegou o quê, quais arquivos realmente mudaram, onde houve falha e quais instruções o agente está seguindo.

O **Agent Control** transforma essa execução em um painel técnico claro, auditável e inteiramente local:

- **Enxergue a execução em tempo real** em um grafo interativo fluido, com física de colisão, inércia, zoom logarítmico ancorado no cursor e foco por turno.
- **Audite mudanças reais de código** com árvore de arquivos do projeto e diffs honestos comparados diretamente contra o `HEAD` do Git.
- **Mantenha contexto e skills organizados em Markdown**, editáveis em modo Visual ou Raw, com terminal integrado e assistência opcional de IA transparente (BYOK).
- **Aprenda com o histórico** comparando execuções lado a lado, analisando falhas/duração por ferramenta e exportando relatórios em Markdown ou JSON.

---

## Tudo que o aplicativo faz hoje

### 1. Observabilidade e Integração de Harness
- Contrato canônico de eventos (`CanonicalEvent`) com ingestão incremental e *file watcher* local não bloqueante.
- **Integração Antigravity** (Lifecycle Hooks + `transcript.jsonl`) com autorização explícita, prévia das configurações antes de aplicar e três perfis de privacidade/detalhe: `Essencial`, `Detalhado` e `Diagnóstico`.
- **Escopo por turno de prompt:** cada prompt isola os agentes daquele contexto e usa o início da mensagem como título da sessão.
- **Rastreamento real de subagentes e swarms:** sessões-pai permanecem `running`/`waiting` enquanto filhos ou netos delegados ainda executam, e sessões históricas inativas são reconciliadas para `completed`.
- Sincronização ao vivo silenciosa com persistência local em SQLite (`node:sqlite`).

### 2. Grafo Interativo de Sessões
- Visualização dinâmica de usuários, agentes, subagentes, mensagens e retornos com **2 layouts**: Hierárquico (com quebra balanceada para muitos agentes) e Radial.
- **Interação estilo canvas técnico:** arrasto livre com colisão e inércia local, pan com momento (`Espaço + arrastar` ou botão do meio), zoom logarítmico ancorado no cursor com aceleração progressiva no scroll, LOD compacto automático e hibernação sem `rAF` em repouso.
- **Inspetor lateral redimensionável** (ambas as barras laterais) exibindo mensagens sanitizadas, ferramentas usadas (sem poluir o canvas), arquivos alterados e histórico do nó selecionado.
- **Hover e spotlight precisos:** destaque de vizinhos e arestas sem estados travados ao mover o cursor rapidamente.

### 3. Árvore de Arquivos e Diffs Honestos via Git
- Navegação sob demanda na árvore do projeto com separação entre alterações atribuídas pelo harness e alterações reais do filesystem.
- Diff textual unificado comparado ao `HEAD` do Git (`execFileSync` assíncrono, sem shell), com suporte a:
  - arquivos modificados, novos não rastreados e removidos;
  - fallback de último commit quando aplicável;
  - arquivos extensos e diferença de capitalização no Windows;
  - detecção explícita de binários e bloqueio de traversal/symlinks.

### 4. Memória Operacional em Markdown
- Gestão de memória **global** e **por projeto** (local em `.agent-control/` ou centralizada no diretório de dados do app).
- Onboarding guiado que estrutura diretórios sem inventar arquivos `.md` falsos.
- Validação somente leitura de consistência (caminhos quebrados, comandos divergentes, dependências e incompatibilidades de código).
- **Editor Markdown estilo VS Code** com modos Visual e Raw, múltiplas abas, indicador de modificação, desfazer/refazer (100 níveis), cópia sempre em Markdown bruto e proteção contra perda de rascunhos.

### 5. Biblioteca de Skills, Terminal Real e Credenciais do SO
- Organização em **escopo global** e **por projeto** (`.agents/skills/`), 10 categorias padrão + categorias personalizadas e descoberta compatível com `npx skills add`.
- CRUD completo, duplicação, cópia/movimentação entre escopos com detecção de conflitos e importação/exportação via diálogos nativos do sistema operacional.
- **Terminal real integrado** com confirmação explícita antes de executar, streaming IPC, aviso de privilégios locais e cancelamento seguro.
- **Credential Store nativo do SO** via `electron.safeStorage` com canais IPC *write-only* (segredos nunca retornam ao renderer; apenas referências ficam em `app_preferences`).

### 6. IA Opcional com Transparência Total (BYOK)
- Gateway HTTP executado exclusivamente no processo principal (`HttpAiGateway`), com allowlist fixa HTTPS para **Google Gemini** (`v1/interactions`, `store: false`), **OpenAI** e **Anthropic**.
- **Filtro unificado de modelos textuais** em todos os provedores (remove modelos não voltados a saída de texto).
- **Transparência obrigatória antes de enviar:** exibe provedor, host, modelo, referência da credencial (sem a chave), itens, tamanho e payload literal exato, exigindo confirmação explícita e permitindo cancelamento via `AbortController`.
- **Criação guiada de skills** com questionário adaptativo (3–10 perguntas) e **edição assistida por diff unificado** para skills e documentos de memória (aplica no editor dentro da pilha de Undo, sem gravar direto em disco).

### 7. Histórico Analítico, Comparação e Retenção
- Métricas de duração, falhas e uso de ferramentas, com aviso explícito de truncamento em recortes muito grandes.
- **Comparação lado a lado** entre execuções com deltas, arquivos compartilhados/exclusivos e tabela comparativa por ferramenta.
- Pesquisa paginada de eventos com filtros rápidos na barra lateral.
- Relatórios e planos de melhoria em Markdown baseados em evidências, exportação local atômica (`.md` e `.json`), visualização do tamanho do banco SQLite em disco e exclusão explícita de sessões com confirmação.

### 8. Interface Mineral (Escuro e Claro)
- Tema **Escuro** (obsidiana mineral) e tema **Claro** (calcário quente, grafite fosco e terracota queimada) com contraste WCAG AA e persistência local.
- Scrollbars alinhadas ao design system, animações rápidas e funcionais (desativadas sob `prefers-reduced-motion: reduce`), navegação por teclado e foco visível consistente.

---

## Privacidade e Segurança por Design

- **Offline e local-first por padrão:** histórico, eventos, memória e skills permanecem na sua máquina.
- **Única comunicação externa opcional:** chamadas a provedores de IA configurados com a **sua** chave, sempre após confirmação explícita do payload literal.
- **Fronteiras Electron endurecidas:** `preload` restrito, 55 canais IPC `invoke` + 1 canal `push` (`56` métodos no bridge), escrita atômica de arquivos, bloqueio de symlinks/path traversal (`O_NOFOLLOW`/`O_EXCL`) e credenciais *write-only* protegidas pelo SO.

Consulte [docs/seguranca/privacidade.md](docs/seguranca/privacidade.md) para detalhes completos.

---

## Arquitetura e Stack

- **Runtime:** Electron + React 19 + TypeScript (monólito modular com separação entre `core`, `adapters`, `infrastructure`, `main`, `preload` e `app`/`modules`).
- **Persistência:** SQLite nativo (`node:sqlite`), sem dependências nativas externas, com **4 migrações** (`v1`–`v4`) e índices de consulta.
- **Qualidade:** Vitest (**36 suítes / 244 testes**), Biome (lint e formatação) e `electron-vite`.
- **Requisitos:** Node.js `>= 22.12.0` (sem necessidade de Rust ou compilador C++).
- **Sistemas:** Windows e Linux *(validação completa atual em Windows; smoke test/validação Linux no roadmap)*.

---

## Comece em 1 minuto

```bash
git clone https://github.com/P3dro236/AgentControl.git
cd AgentControl
npm install
npm run dev
```

### Scripts disponíveis

| Comando | Descrição |
|---|---|
| `npm run dev` | Inicia o aplicativo em desenvolvimento (`electron-vite dev`) |
| `npm run typecheck` | Valida tipagem isolada (`tsconfig.node.json` e `tsconfig.web.json`) |
| `npm run lint` | Executa lint e verificação de formatação com Biome |
| `npm run format` | Formata o código com Biome |
| `npm run test` | Executa a suíte de testes automatizados com Vitest |
| `npm run build` | Gera o build de produção em `out/` (`main`, `preload`, `renderer`) |

---

## Roadmap

As Fases 0 a 7 estão concluídas (todos os 12 módulos arquiteturais ativos). Próximos passos planejados para a **Fase 8**:
- Novos adaptadores de harness (**Claude Code** e **Codex**).
- Validação completa e empacotamento/releases para **Windows e Linux**.
- Polimento contínuo de acessibilidade e experiência visual.

Consulte [docs/produto/roadmap.md](docs/produto/roadmap.md).

---

## Documentação

Veja [docs/README.md](docs/README.md) para visão de produto, arquitetura, modelo canônico de eventos, integrações, persistência, segurança, estratégia de testes e ADRs (`ADR-0001` a `ADR-0012`).

---

## Licença (MIT)

Este projeto é software **open source** distribuído sob a **Licença MIT**. Você é livre para usar, copiar, modificar, mesclar, publicar, distribuir, sublicenciar e/ou vender cópias do software, desde que mantenha o aviso de direitos autorais e a permissão abaixo.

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

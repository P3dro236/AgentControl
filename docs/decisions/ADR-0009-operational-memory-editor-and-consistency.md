# ADR-0009 — Memória Operacional, Editor Markdown e Diagnóstico de Consistência (Fase 4)

- Status: Aceito
- Decisão: Padronizar os caminhos locais e centrais de memória em `<dataDir>/memory/` (Windows e Linux), alinhar o template do projeto em **7 arquivos mínimos obrigatórios + 4 complementares/condicionais**, adotar editor Visual/Raw seguro em TypeScript/React sem `dangerouslySetInnerHTML` (reutilizável na Fase 5) e implementar diagnóstico de consistência estritamente somente leitura.

## Contexto
A Fase 4 exige estrutura de diretórios local ou central, contexto global e por projeto, prompt de onboarding com caminho absoluto (sem que o Agent Control invente conteúdo), detecção de arquivos mínimos, editor visual/Raw estilo VS Code (cópia sempre em Markdown bruto) e validação de consistência ([operational-context.md](../architecture/operational-context.md), [ADR-0002](ADR-0002-markdown-memory.md), [skills-and-editor.md](../interface/skills-and-editor.md)).

Também era necessário resolver duas pendências registradas em `.agent-control/TODO.md`:
1. Caminhos padrão da pasta central de memória em Windows e Linux.
2. Alinhamento entre a lista base de 9 arquivos de `operational-context.md` e os 11 arquivos adotados no próprio repositório `.agent-control/`.

## Decisão
- **Caminhos padrão (Windows e Linux):** derivados de `<dataDir>/memory/` (onde `<dataDir>` é `AGENT_CONTROL_DATA_DIR` quando definido, ou `<app.getPath('userData')>/data` — `%APPDATA%/agent-control/data` no Windows e `$XDG_CONFIG_HOME/agent-control/data` / `~/.config/agent-control/data` no Linux):
  - **Contexto Global (`global`):** `<dataDir>/memory/global/` (recomendados: `README.md`, `DEVELOPER_PROFILE.md`, `GLOBAL_RULES.md`, além de quaisquer `.md` criados pelo usuário ou harness).
  - **Contexto por Projeto (`project`):** conforme `project.memoryLocation` persistido em `projects` (schema permanece `v3`):
    - `'project'`: `<project.rootPath>/.agent-control/` (versionado junto ao código).
    - `'central'`: `<dataDir>/memory/projects/<project.id>/` (fora do repositório).
  - Alterar `memoryLocation` atualiza apenas a referência no banco SQLite sem remover ou sobrescrever arquivos existentes em nenhum dos dois locais.
- **Alinhamento do template do projeto (7 mínimos + 4 complementares/condicionais):**
  - **7 mínimos obrigatórios para concluir o onboarding (`REQUIRED_PROJECT_MEMORY_FILES`):** `README.md`, `PROJECT_CONTEXT.md`, `ARCHITECTURE.md`, `CURRENT_STATE.md`, `DECISIONS.md`, `TODO.md` e `logs/activity.md` (considerados preenchidos quando existem como arquivo regular não-symlink com `trim().length > 0`).
  - **4 complementares/condicionais (`OPTIONAL_PROJECT_MEMORY_FILES`):** `AGENT_INSTRUCTIONS.md`, `IMPLEMENTATION_HISTORY.md`, `design/DESIGN_SYSTEM.md` e `design/UI_UX.md`.
- **Bootstrap sem conteúdo inventado:** `context:init-structure` cria apenas as pastas (`<memoryRoot>`, `design/`, `logs/` para projetos; `<memoryRoot>` para global), **nunca** escreve arquivos `.md` fictícios. O prompt de onboarding exibe o caminho absoluto e instrui o harness a analisar código/documentação, propor alterações e aguardar confirmação explícita do usuário antes de gravar Markdown.
- **Editor Visual/Raw seguro e reutilizável:**
  - Parser AST e inline em TypeScript puro (`src/shared/utils/markdown-parser.ts`) + renderizador React (`src/shared/components/MarkdownRenderer.tsx`) sem `dangerouslySetInnerHTML`, bloqueando esquemas `javascript:`, `data:` e `vbscript:`.
  - **Modo Visual** por padrão ao abrir arquivos existentes, sem exibir marcadores Markdown (`#`, `**`, `` ` ``, `- [ ]`, `---`), permitindo alternar checkboxes de tarefas e editar inline o texto de títulos/parágrafos. Arquivos novos vazios criados via **Novo arquivo** abrem diretamente em **Modo Raw** para edição imediata.
  - **Modo Raw** acessível pelo menu de três pontos (`⋯`), editando o Markdown bruto em `<textarea>`.
  - Pilha explícita de **Desfazer/Refazer** por aba (limite 100 estados).
  - **Copiar** retorna **sempre o Markdown bruto**, independentemente do modo exibido.
  - **Salvar** grava mediante ação explícita (`createOnly` usa flag `wx` para impedir sobrescrita silenciosa). Limite de `512 KB`, extensão `.md` obrigatória, leitura com `fd` único (`openSync` + `fstatSync`) e bloqueio de symlinks (inclusive quebrados).
- **Diagnóstico de consistência somente leitura:** verifica `broken_path`, `divergent_command` (`npm run <script>` vs `package.json`), `dependency_mismatch` (citações `pkg@major` vs `package.json`) e `code_incompatibility` (arquivos mínimos ausentes/vazios e divergências estruturais), sem corrigir arquivos automaticamente, gerando prompt de reconciliação copiável para o harness.

## Consequências
- Zero novas dependências externas; o editor Markdown será reutilizado diretamente na Fase 5 (Skills).
- Nenhuma migração SQL adicional (`schemaVersion` permanece `3`).

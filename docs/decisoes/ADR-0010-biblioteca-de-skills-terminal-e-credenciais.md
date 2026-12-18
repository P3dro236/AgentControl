# ADR-0010 — Biblioteca de Skills, Terminal Real e Credential Store (Fase 5)

- Status: Aceito
- Decisão: Padronizar a biblioteca de skills em Markdown em `<dataDir>/skills/global/` (global) e `<project.rootPath>/.agents/skills/` (projeto), adotar layout canônico `<categoryFolder>/<skillSlug>/SKILL.md` com compatibilidade para descoberta de skills instaladas via `npx skills add`, reutilizar o editor Visual/Raw seguro da Fase 4, executar o terminal real de skills via `node:child_process.spawn` com confirmação explícita e streaming IPC, e implementar o Credential Store nativo do SO via `electron.safeStorage` com canal IPC **write-only** (sem leitura de segredo no renderer) e schema SQLite mantido em `v3`.

## Contexto
A Fase 5 exige biblioteca e escopos, editor estilo VS Code (preview visual e Raw), CRUD com importação/exportação, terminal real incluindo `npx skills add`, movimentação entre escopos com detecção de conflitos e Credential Store ([roadmap.md](../produto/roadmap.md), [skills-e-editor.md](../interface/skills-e-editor.md), [privacidade.md](../seguranca/privacidade.md)).

Também mantém o compromisso de **zero novas dependências npm** (`node-pty` exigiria compilador C++/`node-gyp`, ausente no requisito base definido em [ADR-0004](ADR-0004-runtime-desktop-e-ipc.md)) e nenhuma migração SQL adicional (`schemaVersion` permanece `3`).

## Decisão

### 1. Escopos e caminhos padrão (Windows e Linux)
- **Global (`global`):** `<dataDir>/skills/global/` (derivado de `AGENT_CONTROL_DATA_DIR` quando definido, ou `<app.getPath('userData')>/data`, em simetria com `<dataDir>/memory/global/` de [ADR-0009](ADR-0009-memoria-operacional-editor-e-consistencia.md)).
- **Projeto (`project`):** `<project.rootPath>/.agents/skills/` (compatível com a convenção `.agents/` já adotada no projeto e com a CLI `npx skills add`).

### 2. Estrutura, categorias e compatibilidade com `npx skills add`
- **10 categorias padrão:** `Architecture`, `Backend`, `Frontend`, `UI/UX`, `Design`, `Testing & QA`, `DevOps`, `Security`, `Documentation` e `Workflow` (mapeadas para pastas slugificadas `architecture`, `backend`, `frontend`, `ui-ux`, `design`, `testing-qa`, `devops`, `security`, `documentation`, `workflow`), além de categorias personalizadas slugificadas pelo usuário.
- **Estrutura canônica criada pelo Agent Control:** `<categoryFolder>/<skillSlug>/SKILL.md` (somente Markdown na v1, limite `512 KB`, `O_NOFOLLOW`, cadeia livre de symlinks e contenção via `realpathSync.native`).
- **Descoberta compatível com CLI:** o leitor também reconhece skills planas `<skillSlug>/SKILL.md` e `.agents/skills/<skillSlug>/SKILL.md` (exibidas sob `Sem categoria`), permitindo editar, duplicar, exportar ou organizar skills instaladas via `npx skills add`.

### 3. Conflitos, duplicidade e movimentação segura
- **Tipos detectados:** colisão de caminho/slug no mesmo escopo (`slug_duplicate_same_scope`) e duplicidade provável entre `Global` e `Projeto` (`cross_scope_duplicate`). Não promete resolução semântica perfeita.
- **Sem sobrescrita silenciosa:** criações, duplicações, importações e transferências usam `O_EXCL` e checagem explícita de colisão de slug/caminho (`SKILL_CONFLICT`).
- **Copiar vs Mover:** `copy` preserva a origem; `move` recusa a operação (`NON_EMPTY_SKILL_DIR`) caso a pasta da skill contenha arquivos auxiliares além de `SKILL.md` (evitando perda silenciosa de dados) e só remove `SKILL.md` de origem + diretórios pai vazios via `rmdirSync` **após** gravação bem-sucedida no destino.
- **Exclusão segura:** exige `confirmed: true`, remove apenas `SKILL.md` (`unlinkSync`) e poda diretórios pai vazios com `rmdirSync` (nunca remoção recursiva).

### 4. Importação e exportação via diálogos nativos no processo principal
- `skills:import` e `skills:export` executam `dialog.showOpenDialog` e `dialog.showSaveDialog` diretamente no processo principal (`main`), impedindo que o renderer forneça caminhos arbitrários do sistema de arquivos do host.

### 5. Terminal real de skills (`node:child_process.spawn`)
- Executa comandos locais reais com os privilégios do usuário, **sem alegar sandbox própria**, via `spawn(command, [], { shell: true })` (garantindo compatibilidade com `@scope/pkg` em `npx skills add` e inicialização rápida):
  - Windows: `cmd.exe` (via `ComSpec`, `windowsHide: true`).
  - Linux/POSIX: `/bin/sh` (`detached: true` para encerramento do grupo de processos).
- `cwd` é resolvido exclusivamente no processo principal (`<realProjectRoot>` ou `<realGlobalSkillsRoot>`).
- Comando limitado a linha única (`1..2048` caracteres, sem `\0`, `\r` ou `\n`), exige confirmação explícita (`confirmed: true`), concorrência máxima `1` (`TERMINAL_BUSY`), timeout padrão de `5 minutos`, buffer circular de `400` chunks / `256 KB` com remoção de sequências ANSI, envio de stdin, cancelamento com encerramento de árvore (`taskkill /T /F` no Windows; `SIGTERM` no grupo POSIX) e `stopAll()` no desligamento do app.
- Nunca executa comandos automaticamente a partir de logs ou conteúdo de Markdown.

### 6. Credential Store nativo do SO (`electron.safeStorage`)
- Usa `electron.safeStorage` (DPAPI no Windows; Secret Service / KWallet no Linux).
- Só é considerado disponível quando `isEncryptionAvailable() === true` **e** `getSelectedStorageBackend()` não é `'basic_text'` nem `'unknown'` (recusando armazenamento sem cofre nativo real).
- Os blobs criptografados (base64) ficam em `<dataDir>/credentials/credentials.vault.json` (modo `0o600`, `O_NOFOLLOW`, gravação atômica via `.tmp` + `renameSync`).
- A tabela `app_preferences` (`credentials.references`) guarda **apenas referências** (`key`, `label`, `updatedAt`), mantendo `schemaVersion = 3` sem segredos ou ciphertext no SQLite.
- Interface IPC **write-only** (`credentials:status`, `credentials:list`, `credentials:set`, `credentials:delete` — **sem** canal `credentials:get`). `readSecretInternal` existe apenas no processo principal para uso futuro do AI Gateway na Fase 6. Segredos nunca são registrados em logs.

## Consequências
- Zero novas dependências npm; `MarkdownEditorPane` passa para `src/shared/components/` para reutilização entre Memória (Fase 4) e Skills (Fase 5).
- Nenhuma migração SQL adicional (`schemaVersion` permanece `3`).
- A criação/edição assistida por IA continua escopo exclusivo da Fase 6, consumindo `CredentialStorePort` diretamente.

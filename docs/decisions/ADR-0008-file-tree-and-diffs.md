# ADR-0008 — Árvore de Arquivos do Projeto e Diffs Honestos (Fase 3)

- Status: Aceito
- Decisão: Exibir árvore de arquivos sob demanda com limites de segurança e calcular diffs textuais exclusivamente a partir de versões confiáveis presentes no `HEAD` do repositório Git local, sem cópias indiscriminadas de arquivos e reportando explicitamente indisponibilidade quando não houver versão anterior.

## Contexto
A especificação exige árvore de projeto, lista de alterações distinguindo eventos do `harness` e do `filesystem`, e visualização de diff quando existirem versões anterior e atual confiáveis ([experience-and-visualization.md](../interface/experience-and-visualization.md), [local-persistence.md](../data/local-persistence.md)), além de definir tratamento seguro para binários, arquivos grandes e arquivos removidos ([pending.md](../product/pending.md)).

## Decisão
- **Árvore de arquivos sob demanda (`files:list-tree`):**
  - Percorre o `rootPath` do projeto registrado respeitando `MAX_TREE_DEPTH = 6` e `MAX_TREE_ENTRIES = 1500` (sinalizando `truncated: true` ao atingir o teto).
  - Ignora symlinks (`lstatSync`), diretórios de artefatos/dependências (`.git`, `node_modules`, `out`, `dist`, `coverage`) e arquivos SQLite (`*.sqlite`, `*.sqlite-wal`, `*.sqlite-shm`).
  - Ordena diretórios antes de arquivos e anota alterações recentes distinguindo visualmente origem `harness` vs `filesystem` e fidelidade `inferred`.
- **Diff textual honesto (`files:get-diff`):**
  - Valida rigorosamente `relativePath` (sem `\0`, sem prefixo `-`, sem caminho absoluto, sem segmentos `.` ou `..`), verifica ausência de symlinks em todos os diretórios ancestrais e confirma contenção via `realpathSync.native` dentro da raiz real do projeto.
  - Invoca `git` via `execFileSync` com `shell: false`, `windowsHide: true`, timeout de `5000ms` e `-c core.quotepath=false`.
  - Resolve `git rev-parse --show-toplevel` para calcular `gitObjectPath` relativo à raiz do repositório, suportando projetos registrados tanto na raiz quanto em subdiretórios de monorepos.
  - Consulta o tamanho do blob em `HEAD` **antes** da leitura via `git cat-file -s HEAD:<gitObjectPath>`:
    - **`too-large`:** arquivo em `HEAD` ou no disco excede `MAX_DIFF_FILE_BYTES = 256 * 1024` (256 KB), ou o miolo alterado excede o teto de complexidade do diff (`600.000` células na matriz DP após corte de prefixo/sufixo comuns).
    - **`binary`:** presença de byte nulo (`0x00`) nos primeiros `8192` bytes do blob em `HEAD` ou do arquivo em disco.
    - **`available` (removido):** arquivo rastreado em `HEAD` e ausente no disco gera diff unificado de remoção (`HEAD` → `Working Tree (removido)`).
    - **`available` (modificado):** diff unificado determinístico com 3 linhas de contexto (`Int32Array` LCS sobre o miolo alterado).
    - **`unchanged`:** conteúdo do disco idêntico ao `HEAD`.
    - **`unavailable`:** pasta sem Git, `HEAD` inexistente (repositório sem commits) ou arquivo não rastreado sem versão anterior confirmada — nunca reconstruindo conteúdo inexistente.

## Consequências
- Zero cópias indiscriminadas de arquivos do usuário no banco ou em disco.
- Nenhum diff é inventado ou inferido quando falta versão base confiável.
- Binários e arquivos grandes são rejeitados antes de carregar payloads pesados na memória do processo principal Electron.

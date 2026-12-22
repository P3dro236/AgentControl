# ADR-0004 — Runtime Desktop e IPC Seguro

- Status: Aceito
- Decisão: Electron + `electron-vite` (Vite) com IPC tipado via `contextBridge` (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`).

## Contexto
O aplicativo precisa rodar em Windows e Linux mantendo todo o monólito modular em TypeScript, com acesso local a file watchers, terminal/processos e Credential Store nativo do sistema operacional (`safeStorage`), atendendo ao fluxo inicial `git clone` → `npm install` → `npm run build` sem exigir toolchain Rust (`rustc`/`cargo`) ou compilador C++ local.

## Decisão
Adotar **Electron** como runtime desktop multiplataforma e **`electron-vite`** (sobre Vite) para o build multi-entrada (`main`, `preload` e `renderer`). Toda comunicação entre a interface React e o processo local passa por canais IPC explícitos expostos via `contextBridge`, sem expor `ipcRenderer` bruto ao renderer.

## Consequências
- Separação explícita de processos: `src/main` (serviços locais e persistência), `src/preload` (ponte mínima em CommonJS `.cjs` compatível com `sandbox: true`) e `src/app` (renderer React sem acesso direto a Node, filesystem ou logs).
- Handlers IPC no processo principal devem validar a origem do frame remetente, validar argumentos e sanitizar erros antes de responder.
- `setWindowOpenHandler` e navegação externa (`will-navigate`) ficam bloqueados por padrão.

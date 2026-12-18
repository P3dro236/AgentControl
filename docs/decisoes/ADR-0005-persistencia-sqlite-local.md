# ADR-0005 — Persistência Local em SQLite (`node:sqlite`)

- Status: Aceito
- Decisão: SQLite local via módulo nativo `node:sqlite` (`DatabaseSync`), modo `WAL`, `foreign_keys = ON`, transações explícitas (`BEGIN IMMEDIATE`) e migrações SQL versionadas.

## Contexto
O Agent Control exige armazenamento local transacional para índices, sessões e eventos, retenção indefinida por padrão e migrações versionadas sem backend externo. Addons nativos C++ compilados via `node-gyp` (como `better-sqlite3`) introduzem risco de falha de build em máquinas sem compilador C++ (`cl`/build-essential) e exigem rebuild por ABI do Electron. Na prova técnica local, o suporte nativo a `node:sqlite` foi confirmado no Node 24 (`v24.22.3`) e no runtime embutido do Electron 45 (`>= 22.12.0`).

## Decisão
Utilizar o módulo builtin `node:sqlite` (`DatabaseSync`), sempre importado com o prefixo obrigatório `node:`, encapsulado atrás da porta `PersistencePort` em `src/core/ports/`. As migrações de schema ficam versionadas em ordem crescente e validadas por checksum SHA-256 (com normalização `CRLF` → `LF` para estabilidade entre Windows e Linux).

## Consequências
- Zero addons nativos C++ para persistência; `npm install && npm run build` funciona sem toolchain nativa adicional.
- O núcleo de domínio (`src/core`) e a UI (`src/app`/`src/modules`) permanecem desacoplados do SQLite, permitindo evolução futura sem reescrever regras de negócio.
- Todas as consultas devem usar prepared statements parametrizados.

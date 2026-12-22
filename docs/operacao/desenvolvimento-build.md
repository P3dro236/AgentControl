# Desenvolvimento e Build

Electron com `electron-vite`, React, TypeScript, SQLite pelo módulo `node:sqlite`, Biome e Vitest ([ADR-0004](../decisoes/ADR-0004-runtime-desktop-e-ipc.md), [ADR-0005](../decisoes/ADR-0005-persistencia-sqlite-local.md)).

## Requisitos
- Node.js 22.15 ou mais recente.
- Git no `PATH`, usado pelos diffs e por parte dos testes.
- Nenhum compilador C++ ou Rust.

## Scripts
| Comando | O que faz |
|---|---|
| `npm run dev` | Abre o aplicativo com recarga automática |
| `npm run lint` | Verifica lint e formatação |
| `npm run format` | Formata o código |
| `npm run typecheck` | Verifica os tipos dos dois projetos TypeScript |
| `npm run test` | Executa a suíte Vitest |
| `npm run build` | Compila para `out/` |
| `npm run preview` | Abre a versão compilada |
| `npm run dist` | Gera instalador, ZIP e portátil para Windows x64 em `release/` |
| `npm run dist:installer`, `npm run dist:zip`, `npm run dist:portable` | Gera só um dos formatos |

## Dados locais
O banco, a memória central, as skills globais e o cofre ficam em `<userData>/data`. No Windows, `%APPDATA%/agent-control/data`.

| Variável | Efeito |
|---|---|
| `AGENT_CONTROL_DATA_DIR` | Usa outra pasta de dados. Não isola o `userData` nem a trava de instância única |
| `AGENT_CONTROL_SMOKE_TEST=1` | Abre, confere banco e IPC, e sai. Ignorada no aplicativo empacotado |

O smoke test roda sobre a versão compilada e usa a pasta de dados ativa. Defina também uma pasta temporária:

```powershell
$env:AGENT_CONTROL_SMOKE_TEST = '1'
$env:AGENT_CONTROL_DATA_DIR = "$env:TEMP/agent-control-smoke"
npm run build
npx electron .
```

A saída esperada começa com `AGENT_CONTROL_SMOKE_OK`.

## Distribuição
Os executáveis não são assinados, e o Windows pode exibir um aviso do SmartScreen. `scripts/package-windows.cjs` repete o empacotamento quando o Windows bloqueia o executável com `EBUSY`. O ZIP extraído e o instalador abrem bem mais rápido que o portátil, que se extrai a cada abertura ([medições](../testes/auditoria-startup.md)).

Não há alvo para Linux em `electron-builder.yml`. O código prevê a plataforma, mas o aplicativo empacotado não foi validado nela.

## Banco e migrações
Cada migração em `src/infrastructure/persistence/migrations/` tem checksum e não pode ser editada depois de publicada. Uma versão antiga do aplicativo não abre um banco já migrado por uma mais nova.

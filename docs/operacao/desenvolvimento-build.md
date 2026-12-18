# Desenvolvimento e Build

## Estado
Fase 0 (Fundação): React + TypeScript, Electron + `electron-vite` (Vite), SQLite via `node:sqlite`, Biome e Vitest definidos após prova técnica ([ADR-0004](../decisoes/ADR-0004-runtime-desktop-e-ipc.md), [ADR-0005](../decisoes/ADR-0005-persistencia-sqlite-local.md)).

## Fluxo desejado
```bash
git clone https://github.com/P3dro236/AgentControl.git
cd AgentControl
npm install
npm run dev
npm run build
```
Requisito inicial: clonar e executar `npm run build`. Não declarar scripts antes de existirem no package.json.

## Scripts disponíveis
- `npm run dev`
- `npm run typecheck`
- `npm run lint`
- `npm run format`
- `npm run test`
- `npm run build`
- `npm run preview`

## Plataformas
Windows e Linux desde a arquitetura inicial. Validar caminhos, watchers, terminal, encerramento de processos e credential store em ambos.

## Distribuição
Instaladores/releases depois da validação funcional.

# Desenvolvimento e Build

## Estado
Repositório em fase de especificação. React + TypeScript definidos; runtime desktop, bundler e banco serão escolhidos após prova técnica.

## Fluxo desejado
```bash
git clone https://github.com/P3dro236/AgentControl.git
cd AgentControl
npm install
npm run dev
npm run build
```
Requisito inicial: clonar e executar `npm run build`. Não declarar scripts antes de existirem no package.json.

## Scripts planejados
- `npm run dev`
- `npm run typecheck`
- `npm run lint`
- `npm run test`
- `npm run build`

## Plataformas
Windows e Linux desde a arquitetura inicial. Validar caminhos, watchers, terminal, encerramento de processos e credential store em ambos.

## Distribuição
Instaladores/releases depois da validação funcional.

# Agent Control — `staging`

Branch de integração com as **últimas alterações validadas** antes de publicação. Este documento lista especificamente o que foi entregue mais recentemente nesta linha (até os adaptadores Claude Code e Codex).

## Últimas alterações incorporadas

### Captura de Claude Code e Codex
- **Adaptadores somente leitura:** sessões, mensagens, ferramentas, arquivos e subagentes lidos dos registros que as duas ferramentas já gravam no computador, após autorização por projeto, sem alterar arquivos e sem custo de tokens ([ADR-0013](docs/decisoes/ADR-0013-captura-passiva-claude-code-e-codex.md)).
- **Trocar pasta:** um projeto movido pode apontar para a nova pasta sem perder o histórico e, com confirmação, juntar-se ao projeto que já a usa.
- **Mensagens legíveis:** o texto digitado aparece sem a marcação acrescentada pelas ferramentas, e o nó do usuário separa `Do usuário` e `Do agente`.
- **Seletor de ferramenta:** Antigravity, Claude Code e Codex em `Integração e Eventos` e nas Opções; a captura ao vivo acompanha todas as integrações habilitadas.

### Empacotamento Windows, inspetor e contraste do mapa
- **Instalador, ZIP e portátil para Windows x64:** `npm run dist` gera em `release/` o instalador por usuário (`AgentControl-0.1.0-setup.exe`), o ZIP para extrair uma única vez (`AgentControl-0.1.0-portable.zip`) e o executável único (`AgentControl-0.1.0-portable.exe`). Cada formato também tem seu script: `dist:installer`, `dist:zip` e `dist:portable`. O empacotamento tenta novamente quando o Windows bloqueia o executável (`EBUSY`). Medições de abertura em [auditoria de abertura](docs/testes/auditoria-startup.md).
- **Executável standalone portátil (`a42a62a`):** configuração do `electron-builder` (`electron-builder.yml`, script `npm run dist:portable`) gerando `AgentControl-0.1.0-portable.exe` (x64, `asar: true`, `electronFuses` de hardening, `unpackDirName: true`) com o ícone próprio do chapéu de espião (`build/icon.svg`, `build/icon.png`, `build/icon.ico` multi-resolução).
- **Inspetor do agente simplificado + abas Recebidas/Enviadas (`11f6a3c`, `c6b9dc6`):** remoção da faixa duplicada de chips, filtro e aba `Histórico`; ocultação de abas vazias; ferramentas agrupadas e recolhíveis com um único botão de expandir por chamada; linha de arquivo abrindo diff direto; separação das mensagens em `Recebidas (n)` e `Enviadas (n)` com acessibilidade e estabilidade de foco em grafo ao vivo.
- **Contraste mais escuro no mapa (`d1cbf44`):** novo token semântico `--color-bg-canvas` (`#070807` no modo escuro e `#dcd8ce` no modo claro) aplicado em `.graph-canvas` e `.graph-canvas--dimmed` para destacar claramente o mapa frente às barras laterais.

### Grafo, câmera e interação
- **Câmera com inércia e zoom logarítmico (`ded5ac7`):** pan com momento ao soltar, zoom logarítmico ancorado no cursor, aceleração progressiva no scroll, pan com `Espaço + arrastar` ou botão do meio do mouse e cancelamento imediato de momento ao arrastar um card.
- **Correção de hover travado nas arestas (`dc940b0`):** ordem SVG estabilizada, `pointer-events: none` nos rótulos de contagem e reconciliação de ponteiro pós-commit durante zoom/pan.
- **Física local e LOD compacto (`eaadb84`, `17bd017`):** colisão em tempo real, inércia local nos nós, hibernação sem `rAF` em repouso, layout hierárquico com quebra em múltiplas linhas e remoção do modo raias (mantendo `hierarchy` e `radial`).

### Interface, temas e usabilidade
- **Modo claro mineral quente (`e1bbc54`):** paleta clara completa (`calcário quente`, grafite fosco e terracota queimada) com contraste WCAG AA validado, seletor persistente nas configurações (`preferences:get-theme` / `preferences:set-theme`) e ícones dedicados.
- **Barras laterais redimensionáveis e simplificação visual (`0da73b5`, `d49a7ea`, `17bd017`):** redimensionamento nas duas laterais, ferramentas exibidas na barra lateral do agente selecionado, sanitização de mensagens, redução de ruído textual, indicador de sync ao vivo estável durante polling e diálogo de opções centralizado.

### Sessões, Antigravity e arquivos
- **Escopo por turno e título do prompt (`8dad0d2`):** cada turno do usuário isola seus próprios agentes no grafo e usa o início do prompt como título da sessão.
- **Estado de espera de subagentes (`89cafb4`):** sessões-pai permanecem `running`/`waiting` enquanto subagentes delegados (incluindo `/swarm`) ainda estão em execução.
- **Reconciliação de sessões inativas (`7b006cb`):** sessões históricas ou presas em `running` são reconciliadas para `completed` com suporte a retomada de turno.
- **Inspetor de diffs corrigido (`8145d88`):** suporte a diffs do último commit, arquivos não rastreados, arquivos extensos e caminhos com diferença de capitalização no Windows.

### Filtro de IA, auditoria e endurecimento (Lotes 0–5)
- **Filtro unificado de modelos de texto (`df77f1c`):** oculta modelos não textuais em todos os provedores (`google-gemini`, `openai`, `anthropic`).
- **Vinculação de swarm e segurança (`72676eb`):** unificação de subagentes de swarm na sessão correta e endurecimento de Electron, privacidade e credenciais.
- **Performance e resiliência (`2e0b0be`):** índices SQLite (`0004_event_query_indexes.ts`), diffs Git assíncronos, file watchers não bloqueantes e sincronização ao vivo resiliente.
- **Correções de domínio e UI (`1e33b8f`, `275126e`, `9a7c3d1`):** ingestão incremental resiliente a linhas extensas, precisão de delegação, projeção do grafo, cascata no histórico, proteção contra race conditions e rascunhos na UI, paginação de IA e expansão de testes de regressão.

## Estado da validação

- **Testes:** 40 suítes / 301 testes passando (`npm run test`).
- **Checks:** `npm run lint`, `npm run typecheck` e `npm run build` verdes.
- **IPC / SQLite:** 68 canais invoke + 1 push (`69` no total) e 5 migrações (`v1`–`v5`).

## Como executar localmente

```bash
git checkout staging
npm install
npm run dev
```

Para validar localmente:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

Consulte [docs/README.md](docs/README.md) para a documentação técnica completa.

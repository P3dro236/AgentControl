# UI/UX — Agent Control

Este documento registra **somente** decisões de experiência, navegação e fluxos já confirmadas em [docs/interface/experience-and-visualization.md](../../docs/interface/experience-and-visualization.md), [docs/interface/skills-and-editor.md](../../docs/interface/skills-and-editor.md), [docs/architecture/operational-context.md](../../docs/architecture/operational-context.md) e [docs/security/privacy.md](../../docs/security/privacy.md).

## Decisões de Experiência Confirmadas

### Direção Geral
- Interface desktop inspirada na organização de harnesses como **Claude**, **Antigravity** e **Codex**.
- O centro da experiência é o **fluxo de execução**, não um dashboard genérico.

### Navegação Principal e Shell Retrátil
- **Tela inicial:** monitoramento, organizada por projetos (unidade central).
- Alternância entre projetos e sessões.
- **Barra lateral esquerda retrátil (`ProjectsRail`):** alternável via botão na topbar ou `Ctrl+B`, recolhida com `aria-hidden` e `inert` (e recolhida automaticamente em viewports estreitos abaixo de `960px`).
- **Menu retrátil à direita (`RightDrawer`):** alternável via botão ou `Ctrl+.`, com acesso a layouts do grafo, módulos (`Arquivos`, `Memória`, `Skills`, `Criar skill (IA)`, `Histórico e métricas`), mapa de atalhos e diagnósticos.
- **Mapa de atalhos de teclado:**
  - `Ctrl+B`: Alternar barra de projetos
  - `Ctrl+.`: Alternar configurações
  - `Ctrl+1..6`: Trocar aba do palco
  - `Esc`: Fechar painel ou inspetor

### Fluxograma de Execução
- Agentes e subagentes como nós centrais no mesmo grafo.
- Mensagens enviadas e recebidas como conexões direcionais inspecionáveis.
- Ferramentas como pequenos nós auxiliares conectados ao agente que as acionou.
- Fases e status visíveis sem competir visualmente com as mensagens.
- Animações indicam atividade, encaminhamento e retorno.
- O grafo **permanece** após a conclusão da execução.
- **Pan, zoom e enquadramento (`SessionGraphCanvas`):** controles de zoom (`40%` a `180%`, passo `15%`), reset para `100%`, `Ajustar` (`fitToView`) e navegação/pan no canvas via setas do teclado (`ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`, `+`, `-`, `0`).
- **Sincronização ao vivo (`useLiveCaptureSync`):** controle persistente na barra superior para ativar/disparar sincronização incremental de eventos em tempo real.
- Seleção de agente abre **painel lateral** com detalhes, mensagens, ferramentas, arquivos e histórico disponíveis.
- **Configurabilidade:** 2 layouts implementados sobre o mesmo `SessionGraphModel` (`hierarchy`, `radial` — [ADR-0007](../../docs/decisions/ADR-0007-graph-engine-and-layouts.md)); selecionáveis na barra do canvas ou em **Opções** e persistidos em `app_preferences`.
- **Palco em abas (Fase 7):** `Fluxograma` (padrão), `Arquivos e Diffs`, `Memória`, `Skills` (ambas mantidas montadas via `.memory-tab-host[hidden]` após a primeira visita para preservar rascunhos), `Histórico` e `Integração e Eventos`, acompanhados de barra de status no rodapé.

### Estados da Tela Principal
- **Ativo:** canvas atualizado em tempo real.
- **Sem agentes:** canvas escurecido e histórico lateral visível (sem reprodução animada de sessões antigas).
- **Concluído:** grafo preservado.
- **Dados incompletos:** indicar indisponibilidade explicitamente e rotular inferências, sem inventar dados.

### Arquivos e Comandos
- Árvore do projeto, lista de alterações e diff apenas quando existirem versões anterior e atual confiáveis.
- Eventos do filesystem devem ser visualmente distinguíveis dos eventos do harness.
- Comandos podem ser expandidos integralmente ou apresentados resumidos.

### Editor de Memória e Skills
- Inspirado no **VS Code**: árvore à esquerda, abas e editor central.
- **Preview visual por padrão** ao abrir arquivos existentes (sem mostrar marcadores Markdown brutos); arquivos novos vazios criados via **Novo arquivo** abrem diretamente em **Modo Raw** para edição imediata ([ADR-0009](../../docs/decisions/ADR-0009-operational-memory-editor-and-consistency.md)).
- **Modo Raw** acessível pelo menu de três pontos (`⋯`).
- **Copiar** sempre retorna **Markdown bruto**.
- Suporte a salvar (`Ctrl+S`), desfazer/refazer (pilha de 100 estados por aba), confirmação inline ao fechar aba suja, edição inline de títulos/parágrafos, toggle de checkboxes e preservação de abas/rascunhos entre contextos (LRU de 10 contextos).
- **Terminal real** integrado para skills (ex.: `npx skills add`), exibindo o comando completo, `cwd` e aviso explícito de que a execução é local sem sandbox própria e responsabilidade do usuário, com streaming ao vivo, envio de stdin e cancelamento ([ADR-0010](../../docs/decisions/ADR-0010-skills-library-terminal-and-credentials.md)).

### Fluxos de IA e Onboarding
- **Criação de skill por IA (implementada — Fase 6):** descrição livre → revisão de escopo → questionário adaptativo de 3 a 10 perguntas → revisão de escopo → classificação (10 padrão ou própria) + slug + preview Visual/Raw → confirmação → gravação (`O_EXCL`). Atalho `Criar skill (IA) · Ativo · F6` no `RightDrawer`.
- **Edição assistida por IA (implementada — Fase 6):** instrução direta (**sem questionário**) em skills e documentos de memória propondo diff unificado/Visual/Raw e aplicando ao editor (pilha de Undo, sem gravar automaticamente em disco).
- **Transparência obrigatória:** identificar provedor, host HTTPS, modelo e referência de credencial (sem a chave), mostrar o payload textual exato (`<details>`) e permitir cancelar antes e durante o envio ([ADR-0011](../../docs/decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md)).
- **Onboarding de memória:** mostra o caminho absoluto e gera prompt preenchido para o harness inspecionar o projeto e propor mudanças mediante confirmação.

### Histórico Analítico e Comparação (Fases 7 e D)
- **Aba `Histórico` (e atalho `Histórico e métricas` no `RightDrawer`):** 4 subvisões em padrão APG (`role="tablist"` / `role="tab"` / `role="tabpanel"` com `tabIndex` rotativo e navegação por `ArrowLeft`, `ArrowRight`, `Home`, `End`): `Visão geral`, `Comparar execuções`, `Pesquisa de eventos` e `Relatório e plano`.
- **Filtros, retenção e copy sem jargão técnico:** barra de filtros (busca, status, harness, ferramenta, período De/Até, somente falhas), faixa de armazenamento (`Armazenamento local: … · Retenção indefinida`, `Exportar backup (.json)`) e região `role="status"` sempre montada no DOM para feedback de ações.
- **Hierarquia e clareza:** KPI principal (`Sessões no recorte`) destacado visualmente sobre os indicadores secundários; exclusão de sessão exige confirmação inline clara (`confirmed === true`) sem expor termos internos de implementação.
- **Transparência de escopo e truncamento:** indica que métricas de skills não são coletadas e que sessões sem medição ficam "sem dado" de consumo; identifica todo custo como estimado; sinaliza truncamento acima de 25.000 eventos no topo e `— (truncado)` em sessões omitidas.
- **Filtro rápido lateral:** `ProjectsRail` inclui filtro rápido de sessões resetado automaticamente ao trocar de projeto.

## Pendente (Não Definido Ainda)

- Fluxos visuais detalhados de configuração assistida/autorização de adaptadores e movimentação/resolução de conflitos de skills.

# UI/UX — Agent Control

Este documento registra **somente** decisões de experiência, navegação e fluxos já confirmadas em [docs/interface/experiencia-e-visualizacao.md](../../docs/interface/experiencia-e-visualizacao.md), [docs/interface/skills-e-editor.md](../../docs/interface/skills-e-editor.md), [docs/arquitetura/contexto-operacional.md](../../docs/arquitetura/contexto-operacional.md) e [docs/seguranca/privacidade.md](../../docs/seguranca/privacidade.md).

## Decisões de Experiência Confirmadas

### Direção Geral
- Interface desktop inspirada na organização de harnesses como **Claude**, **Antigravity** e **Codex**.
- O centro da experiência é o **fluxo de execução**, não um dashboard genérico.

### Navegação Principal
- **Tela inicial:** monitoramento, organizada por projetos (unidade central).
- Alternância entre projetos e sessões.
- **Histórico lateral.**
- **Menu retrátil à direita** com acesso a: Skills, arquivos/contexto, criação de skills e configurações.

### Fluxograma de Execução
- Agentes e subagentes como nós centrais no mesmo grafo.
- Mensagens enviadas e recebidas como conexões direcionais inspecionáveis.
- Ferramentas como pequenos nós auxiliares conectados ao agente que as acionou.
- Fases e status visíveis sem competir visualmente com as mensagens.
- Animações indicam atividade, encaminhamento e retorno.
- O grafo **permanece** após a conclusão da execução.
- Seleção de agente abre **painel lateral** com detalhes, mensagens, ferramentas, arquivos e histórico disponíveis.
- **Configurabilidade:** 3 layouts implementados sobre o mesmo `SessionGraphModel` (`hierarchy`, `swimlanes`, `radial` — [ADR-0007](../../docs/decisoes/ADR-0007-motor-de-grafo-e-layouts.md)); selecionáveis na barra do canvas ou em **Configurações** (`RightDrawer`) e persistidos em `app_preferences`.
- **Palco em abas (Fase 7):** `Fluxograma` (padrão), `Arquivos e Diffs`, `Memória`, `Skills` (ambas mantidas montadas via `.memory-tab-host[hidden]` após a primeira visita para preservar rascunhos), `Histórico` e `Integração e Eventos`, acompanhados de barra de status técnica persistente no rodapé (`Fase 7`).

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
- **Preview visual por padrão** ao abrir arquivos existentes (sem mostrar marcadores Markdown brutos); arquivos novos vazios criados via **Novo arquivo** abrem diretamente em **Modo Raw** para edição imediata ([ADR-0009](../../docs/decisoes/ADR-0009-memoria-operacional-editor-e-consistencia.md)).
- **Modo Raw** acessível pelo menu de três pontos (`⋯`).
- **Copiar** sempre retorna **Markdown bruto**.
- Suporte a salvar (`Ctrl+S`), desfazer/refazer (pilha de 100 estados por aba), confirmação inline ao fechar aba suja, edição inline de títulos/parágrafos, toggle de checkboxes e preservação de abas/rascunhos entre contextos (LRU de 10 contextos).
- **Terminal real** integrado para skills (ex.: `npx skills add`), exibindo o comando completo, `cwd` e aviso explícito de que a execução é local sem sandbox própria e responsabilidade do usuário, com streaming ao vivo, envio de stdin e cancelamento ([ADR-0010](../../docs/decisoes/ADR-0010-biblioteca-de-skills-terminal-e-credenciais.md)).

### Fluxos de IA e Onboarding
- **Criação de skill por IA (implementada — Fase 6):** descrição livre → revisão de escopo → questionário adaptativo de 3 a 10 perguntas → revisão de escopo → classificação (10 padrão ou própria) + slug + preview Visual/Raw → confirmação → gravação (`O_EXCL`). Atalho `Criar skill (IA) · Ativo · F6` no `RightDrawer`.
- **Edição assistida por IA (implementada — Fase 6):** instrução direta (**sem questionário**) em skills e documentos de memória propondo diff unificado/Visual/Raw e aplicando ao editor (pilha de Undo, sem gravar automaticamente em disco).
- **Transparência obrigatória:** identificar provedor, host HTTPS, modelo e referência de credencial (sem a chave), mostrar o payload textual exato (`<details>`) e permitir cancelar antes e durante o envio ([ADR-0011](../../docs/decisoes/ADR-0011-gateway-de-ia-questionario-e-transparencia.md)).
- **Onboarding de memória:** mostra o caminho absoluto e gera prompt preenchido para o harness inspecionar o projeto e propor mudanças mediante confirmação.

### Histórico Analítico e Comparação (Fase 7)
- **Aba `Histórico` (e atalho `Histórico e métricas · Ativo · F7` no `RightDrawer`):** 4 subvisões segmentadas (`Visão geral`, `Comparar execuções`, `Pesquisa de eventos` e `Relatório e plano`), barra de filtros (busca, status, harness, ferramenta, período De/Até, somente falhas) e faixa de retenção/tamanho SQLite (`Retenção indefinida`, `Exportar backup (.json)`).
- **Transparência de escopo e truncamento:** indica explicitamente que tokens, custo estimado e métricas de skills não são coletados; sinaliza truncamento acima de 25.000 eventos no topo e `— (truncado)` em sessões omitidas; exclusão de sessão exige confirmação inline (`confirmed === true`).
- **Filtro rápido lateral:** `ProjectsRail` inclui filtro rápido de sessões resetado automaticamente ao trocar de projeto.

## Pendente (Não Definido Ainda)

- Wireframes detalhados, dimensões exatas de painéis e breakpoints de janela desktop.
- Lista definitiva de algoritmos/layouts de grafo a comparar nos protótipos da Fase 3.
- Mapa de atalhos de teclado e detalhes finos de navegação por foco/acessibilidade (Fase 8).
- ~~Desenho de telas analíticas, comparação de execuções e relatórios (Fase 7).~~ *(Implementado na Fase 7 — polimento visual final permanece na Fase 8.)*
- Fluxos visuais detalhados de configuração assistida/autorização de adaptadores e movimentação/resolução de conflitos de skills.

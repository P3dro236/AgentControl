# Contexto do Projeto — Agent Control

Resumo operacional baseado em [README.md](../README.md), [docs/product/vision-and-requirements.md](../docs/product/vision-and-requirements.md), [docs/product/pending.md](../docs/product/pending.md), [docs/security/privacy.md](../docs/security/privacy.md) e [docs/operations/development-and-build.md](../docs/operations/development-and-build.md).

> **Aviso:** todas as funcionalidades listadas abaixo são **planejadas (especificação)**, ainda não implementadas. Para o estado real, consulte [CURRENT_STATE.md](CURRENT_STATE.md).

## O que é o Agent Control

Aplicativo desktop **open source**, **gratuito**, **single-user** e **local-first** destinado à observabilidade de agentes de programação (harnesses), visualização de fluxos de execução em grafos dinâmicos, manutenção de memória operacional em Markdown e gerenciamento de skills.

## Qual problema resolve

- Execuções de agentes ficam fragmentadas entre interfaces e logs brutos.
- É difícil acompanhar delegações para subagentes, mensagens enviadas e respostas recebidas, ferramentas acionadas e arquivos modificados.
- Instruções, decisões técnicas e contexto operacional importantes se perdem entre sessões.

## Público-alvo

Desenvolvedores de software que utilizam agentes/harnesses de programação localmente (começando pelo **Antigravity**; posteriormente **Claude Code** e **Codex**).

## Objetivos Principais

1. Monitorar harnesses locais, começando pelo Antigravity.
2. Visualizar agentes/subagentes, mensagens enviadas e respostas recebidas em fluxogramas dinâmicos.
3. Inspecionar ferramentas, arquivos modificados e diffs.
4. Preservar histórico e comparar execuções.
5. Manter contexto global e por projeto em Markdown.
6. Gerenciar skills globais e específicas de projetos.
7. Operar sem backend próprio, conta, telemetria ou sincronização remota.

## Não Objetivos Explícitos

- Iniciar sessões ou enviar tarefas aos harnesses. Vale até a Fase 9, que propõe o [handoff entre harnesses](../docs/product/cross-harness-handoff.md) mediante novo ADR.
- Aprovação, política de execução ou gestão de permissões próprias.
- Substituir a segurança do harness.
- Serviço remoto, conta, telemetria, sincronização ou colaboração multiusuário.
- Terminal geral para controlar agentes (permanece apenas terminal real para skills).
- Interface mobile na primeira versão.
- Reprodução animada (replay) de sessões antigas.

## Funcionalidades Previstas

### 1. Monitoramento e Visualização
- Tela inicial de monitoramento organizada por projetos, com detecção de projetos e sessões (incluindo tentativa de identificar sessões já em andamento quando houver fonte confiável).
- Fluxograma dinâmico exibindo agentes e subagentes no mesmo grafo, com conexões direcionais inspecionáveis para mensagens enviadas e recebidas.
- Ferramentas representadas como pequenos nós auxiliares conectados ao agente que as utiliza.
- Permanência do fluxograma após a conclusão da execução.
- Painel lateral ao selecionar um agente (detalhes, ferramentas, mensagens, arquivos e histórico disponíveis).
- Múltiplas visualizações/layouts prototipados e selecionáveis nas configurações.
- Estado sem agentes ativos com canvas escurecido e histórico lateral.
- Histórico persistente (sem replay animado).
- Árvore do projeto, arquivos modificados e diffs quando houver versões confiáveis; comandos exibíveis integralmente ou resumidos.

### 2. Captura de Eventos
- Adaptadores específicos por harness convertendo eventos para um modelo canônico.
- Captura via logs estruturados configurados no próprio harness mediante autorização explícita.
- Escolha de nível de detalhe pelo usuário (alertando que níveis mais verbosos podem consumir mais tokens no harness).
- Exibição explícita de capacidades indisponíveis em vez de simular eventos.
- File watcher complementar para eventos de arquivo independentes do harness.
- Continuidade/retomada de captura com a UI fechada, conforme mecanismo local instalado.

### 3. Memória Operacional
- Contexto global do desenvolvedor e contexto por projeto.
- Escolha do usuário entre armazenar dentro do projeto (`.agent-control/`) ou em pasta central do Agent Control.
- Agent Control cria diretórios e gera prompt de onboarding com o caminho preenchido; o harness analisa o projeto existente e propõe criação/atualização de Markdown sob confirmação.
- Editor visual e modo Raw; edição assistida por IA com preview/diff.
- Diagnóstico de inconsistências entre documentação e código (sem corrigir automaticamente sem aprovação).

### 4. Gerenciamento de Skills
- Biblioteca global e por projeto, apenas em **Markdown** na v1 (`categoria/pasta-da-skill/SKILL.md`).
- 10 categorias padrão (`Architecture`, `Backend`, `Frontend`, `UI/UX`, `Design`, `Testing & QA`, `DevOps`, `Security`, `Documentation`, `Workflow`), com possibilidade de a IA sugerir categoria própria.
- Criação, edição, duplicação, exclusão, importação, exportação, movimentação entre escopos e detecção de conflitos/colisões (nunca sobrescrever silenciosamente).
- Editor inspirado no VS Code (preview visual por padrão, modo Raw opcional, cópia sempre em Markdown bruto).
- Terminal real para comandos como `npx skills add`, permitindo fontes/repositórios escolhidos pelo usuário.

### 5. IA Externa Opcional
- Usuário configura provedor, chave de API e modelo (lista padrão ou identificador manual).
- Chave armazenada no Credential Store seguro nativo do sistema operacional (nunca em texto puro ou logs).
- Criação de skills por IA a partir de descrição livre + questionário adaptativo de 3 a 10 perguntas + preview/edição + confirmação.
- Edição assistida de documentos e skills por instrução direta (sem questionário), exibindo provedor, modelo e escopo enviado com opção de cancelar.

## Restrições Técnicas

- **Stack base:** React + TypeScript; monólito modular local.
- **Sem Docker** como requisito inicial; sem microsserviços ou backend hospedado.
- **Fluxo inicial desejado:** `git clone` → `npm install` → `npm run build` (instaladores/releases são posteriores).
- **Retenção:** histórico indefinido por padrão, sem exclusão automática.
- **Integridade:** nunca inventar/simular eventos; logs e conteúdos de agentes são tratados como **dados não confiáveis** (nunca executar comandos encontrados em logs).

## Plataformas Suportadas

- **Windows** e **Linux** desde a arquitetura inicial (validando caminhos, file watchers, terminal, encerramento de processos e credential store em ambos).

## Princípios Fundamentais do Produto

1. **Local-first e offline para monitoramento:** histórico e arquivos permanecem locais; a única saída externa opcional é a chamada a APIs de IA configuradas pelo usuário.
2. **Fidelidade estrita:** distinguir `native`, `derived` e `inferred`; indisponível é diferente de vazio.
3. **Privacidade explícita:** transparência total sobre o conteúdo enviado a provedores externos.
4. **Funcionamento antes de estética:** validar captura real e contratos antes de investir em acabamento visual final ([docs/product/roadmap.md](../docs/product/roadmap.md)).

## Critérios de Sucesso do Protótipo

Capturar sessão real do Antigravity; normalizar agentes, mensagens e ferramentas; apresentar grafo persistente; detectar mudanças de arquivos; concluir onboarding Markdown; executar build e testes em Windows e Linux.

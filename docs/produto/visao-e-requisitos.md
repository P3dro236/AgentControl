# Visão e Requisitos

## Problema
Execuções de agentes de programação ficam fragmentadas entre interfaces e logs. É difícil acompanhar delegações, mensagens de ida e volta, ferramentas e arquivos alterados. Instruções importantes também se perdem entre sessões.

## Proposta
Agent Control é um aplicativo desktop local para observar harnesses, representar execuções em fluxogramas, manter memória operacional em Markdown e gerenciar skills.

## Público e premissas
- Desenvolvedores que usam agentes de programação.
- Single-user, open source, gratuito e local-first.
- Windows e Linux.
- Integrações com Antigravity, Claude Code e Codex.
- React + TypeScript; monólito modular.
- Sem Docker como requisito inicial.

## Requisitos funcionais

### Monitoramento
- Tela inicial de monitoramento, organizada por projetos.
- Detectar projetos e sessões; tentar identificar sessões já em andamento quando houver fonte confiável.
- Exibir agentes e subagentes no mesmo fluxograma dinâmico.
- Mostrar visualmente mensagens enviadas e respostas recebidas.
- Ferramentas aparecem como pequenos nós conectados ao agente que as utiliza.
- Fluxo permanece após a conclusão.
- Seleção de agente abre painel lateral com detalhes, ferramentas, mensagens, arquivos e histórico disponíveis.
- Visualizações alternativas serão prototipadas e selecionáveis nas configurações.
- Sem agentes ativos: canvas escurecido e histórico ao lado.
- Histórico persistente; sem reprodução animada de execuções antigas.
- Exibir árvore do projeto, arquivos modificados e diffs quando houver versões disponíveis.
- File watcher complementa eventos de arquivo emitidos pelo harness.
- Comandos podem ser exibidos integralmente ou resumidos na apresentação.

### Captura
- Adaptadores específicos convertem eventos para um modelo canônico.
- Captura por logs estruturados configurados no próprio harness.
- O usuário escolhe nível de detalhe; níveis mais verbosos podem consumir mais tokens.
- Mostrar capacidades indisponíveis em vez de simular eventos.
- Captura continua com a UI fechada, conforme mecanismo local instalado.

### Memória operacional
- Contexto global do desenvolvedor e contexto por projeto.
- O usuário escolhe armazenar documentos dentro do projeto ou em pasta central.
- Agent Control cria diretórios; harness analisa o projeto e cria/atualiza Markdown.
- Onboarding gera prompt com o caminho automaticamente preenchido.
- Harness deve verificar documentação existente e propor o que precisa ser salvo/alterado, com confirmação.
- Agentes consultam a memória no início do trabalho e a atualizam quando necessário.
- Editor visual e modo Raw; edição assistida por IA com preview/diff.
- Detectar inconsistências entre documentos e código.

### Skills
- Biblioteca global e por projeto.
- Criar por IA a partir de descrição livre e questionário adaptativo de 3 a 10 perguntas.
- Questionário somente na criação; edição usa instrução direta.
- Preview, edição e confirmação antes de salvar.
- Somente Markdown na primeira versão.
- Categoria automática; criar pasta de categoria e pasta da skill.
- Mover skills entre escopos global e projeto.
- Editor inspirado no VS Code, com preview visual por padrão e Raw opcional.
- Copiar sempre o Markdown bruto.
- Terminal real para comandos como `npx skills add`.
- Permitir fontes/repositórios escolhidos pelo usuário.
- Criar, editar, duplicar, excluir, importar e exportar.
- Evitar conflitos e colisões de nomes/caminhos.

### IA
- Usuário informa provedor, chave e modelo.
- Oferecer modelos padrão e permitir inserir manualmente o identificador.
- Chave no armazenamento seguro do sistema operacional.
- IA pode editar documentos e skills a partir de instrução natural.

## Não objetivos
- Iniciar sessões ou enviar tarefas aos harnesses. Este limite vale hoje. A Fase 9 propõe revê-lo com o [handoff entre harnesses](handoff-entre-harnesses.md), mediante novo ADR.
- Aprovação, política de execução ou gestão de permissões próprias.
- Substituir a segurança do harness.
- Serviço remoto, conta, telemetria, sync ou colaboração.
- Terminal geral para controlar agentes.
- Mobile na primeira versão.

## Requisitos não funcionais
Monitoramento offline; dados locais; retenção indefinida por padrão; interface fluida; animações informativas; suporte Windows/Linux; privacidade explícita quando a API externa for usada.

## Critérios de sucesso do protótipo
Capturar sessão real do Antigravity; normalizar agentes/mensagens/ferramentas; apresentar grafo persistente; detectar mudanças de arquivos; concluir onboarding Markdown; executar build e testes nas plataformas-alvo.

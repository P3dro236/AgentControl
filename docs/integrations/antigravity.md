# Integração Antigravity

Antigravity é a primeira integração real do Agent Control. A prova técnica concluída na Fase 2 confirmou o suporte via **Lifecycle Hooks** (`<projectRoot>/.agents/hooks.json`) e **Transcripts locais** (`~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`), registrados em [ADR-0006](../decisions/ADR-0006-antigravity-integration.md).

## Estratégia
1. Detectar diretórios de instalação em `~/.gemini/{antigravity,antigravity-cli,antigravity-ide,config}` (ignorando symlinks).
2. Inspecionar capacidades reais declaradas.
3. Gerar preview das alterações (`.agents/hooks.json`, backup `.bak` quando aplicável, script coletor no diretório de dados do Agent Control e regra opcional no perfil `Diagnóstico`).
4. Exibir aviso sobre impacto em tokens quando aplicável e solicitar **autorização explícita**.
5. Gravar a chave `"agent-control-observer"` em `.agents/hooks.json` preservando demais hooks do usuário, sem alterar permissões ou políticas do harness.
6. Ler incrementalmente o stream de hooks (`<dataDir>/streams/<projectId>/antigravity-hooks.jsonl`) e os transcripts associados ao `rootPath` do projeto usando cursores persistidos no SQLite.
7. Normalizar eventos para o modelo canônico e registrar o consumo de cada resposta (`input_tokens`, `cache_read_tokens` e `output_tokens`), quando o transcript o informa ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)).
8. Manter captura com a UI fechada via execução direta do coletor pelo próprio Antigravity, retomando a leitura por cursor ao reabrir o app.

## Eventos capturados
Sessões (`SessionStart`, `Stop`, `USER_INPUT` no passo 0), agentes/subagentes e delegações (`invoke_subagent`), respostas em texto (`PLANNER_RESPONSE`), mensagens enviadas/recebidas (`send_message`, `[Message] sender=<uuid>`), ferramentas e resultados (`PLANNER_RESPONSE` + `MODEL:GENERIC`, ligados pelo número do passo; `PreToolUse` e `PostToolUse` só quando não há transcript), término de comandos em segundo plano (`[Message] sender=<id>/task-N`), fases (`enter_plan_mode`, `exit_plan_mode`), comandos e arquivos modificados (`write_file`, `edit_file`).

## Perfis de detalhe validados
- **Essencial (`essential`):** status, agentes/subagentes, delegações, ferramentas (sem payloads), fases e arquivos; mensagens com `visibility: 'metadata-only'`. **Impacto em tokens:** nenhum (leitura passiva).
- **Detalhado (`detailed`):** inclui resumos truncados de mensagens (`visibility: 'summary'`) e entradas/saídas resumidas de ferramentas. **Impacto em tokens:** nenhum (leitura passiva).
- **Diagnóstico (`diagnostic`):** payloads completos disponíveis (com limite de segurança), eventos `PreInvocation`/`PostInvocation` e opção de instalar `.agents/rules/agent-control-observability.md`. **Impacto em tokens:** a regra opcional consome parte do orçamento de regras do Antigravity (`20.000` tokens); aviso explícito exibido antes da ativação.

## Sessões em andamento
O projeto de cada conversa vem da pasta registrada em `~/.gemini/<produto>/conversation_summaries.db`, aberto somente para leitura. Sem registro, vale a citação do `rootPath` no início do transcript, com fronteira exata de caminho. Pastas anteriores do projeto também contam. Quando o início (`step_index: 0` / `SessionStart`) não puder ser reconstruído, a sessão é marcada como `observedLate: true`.

## Manutenção dos arquivos
- O coletor é regravado quando a versão do aplicativo muda. O stream de hooks é trocado ao passar de 8 MB, depois de lido.
- Ao trocar a pasta do projeto, os hooks vão para a nova e saem da antiga. A ativação falha se a pasta não existir.
- A remoção apaga a chave, a regra, o coletor, o stream, a cópia `.bak` quando igual ao arquivo restaurado e as pastas que ficarem vazias.
- Os hooks dependem do Node.js. Sem ele a pré-visualização avisa: a captura continua, mas o fim da sessão é inferido após 2 minutos.

## Aceitação
- Captura sessão real/fixture anonimizada sem eventos inventados.
- Distingue agentes/subagentes quando IDs existirem.
- Mostra ida e resposta (`agent.message.sent` / `agent.message.received`).
- Associa ferramenta ao agente quando houver vínculo explícito.
- Persiste após fechar/reabrir e retoma leitura por cursor sem duplicatas.
- Expõe campos indisponíveis com clareza. Sem consumo no transcript, a sessão mostra "sem dado".

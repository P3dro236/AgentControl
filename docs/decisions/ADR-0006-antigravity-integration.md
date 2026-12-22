# ADR-0006 — Integração Antigravity via Hooks e Transcripts Locais

- Status: Aceito, alterado por [ADR-0014](ADR-0014-transcripts-as-primary-source-and-real-time-capture.md) e [ADR-0015](ADR-0015-token-usage-and-loop-detection.md)
- Decisão: Observabilidade híbrida do Antigravity combinando **Lifecycle Hooks** (`<projectRoot>/.agents/hooks.json`) e leitura incremental de **Transcripts nativos** (`~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`).

## Contexto
A prova técnica sobre a documentação oficial e os artefatos locais do Antigravity confirmou três mecanismos:
1. **Lifecycle Hooks (`hooks.json`):** eventos `SessionStart`, `PreToolUse`, `PostToolUse`, `PreInvocation`, `PostInvocation` e `Stop`, executando comandos locais que recebem JSON `camelCase` no `stdin` (`conversationId`, `workspacePaths`, `transcriptPath`, `toolCall`, `stepIdx`, `error`, `terminationReason`, `fullyIdle`). Hooks de workspace são *fail-open*.
2. **Transcripts nativos (`transcript.jsonl`):** log JSONL incremental mantido pelo próprio Antigravity em `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<id>/.system_generated/logs/transcript.jsonl`, contendo `USER_INPUT`, `PLANNER_RESPONSE` (com `tool_calls`, onde os valores de `args` podem vir serializados como string JSON), `MODEL:GENERIC` (resultados e `exit_code`) e `SYSTEM:SYSTEM_MESSAGE` (mensagens `[Message] sender=<uuid>`).
3. **ConversationService HTTP:** exige `ANTIGRAVITY_LS_ADDRESS` e `ANTIGRAVITY_CSRF_TOKEN` efêmeros injetados apenas em subshells internos de um turno ativo, não sendo adequado para descoberta standalone a partir de um aplicativo desktop independente.

## Decisão
- **Captura contínua via hooks:** o Agent Control gera um script coletor Node *fail-open* em seu diretório de dados (`<dataDir>/hooks/antigravity-collector-<projectId>.mjs`) que grava eventos JSONL em `<dataDir>/streams/<projectId>/antigravity-hooks.jsonl` (mantendo a captura ativa mesmo com a UI do Agent Control fechada e sem poluir o repositório do usuário com logs). O script responde `{}` (e `{"decision":"allow"}` no `Stop`), sem alterar políticas ou permissões do harness.
- **Leitura incremental de transcripts:** complementa os hooks com detecção de sessões já em andamento associadas ao `rootPath` do projeto (marcando `observedLate: true` quando `step_index: 0` não estiver presente), resultados de ferramentas, delegações (`invoke_subagent`), mensagens (`send_message` / `[Message] sender=...`) e fases (`enter_plan_mode` / `exit_plan_mode`).
- **Privacidade e não coleta de tokens:** campos `input_tokens`, `cache_read_tokens` e `output_tokens` presentes em `transcript.jsonl` são **explicitamente descartados** pelo parser, preservando [event-model.md](../architecture/event-model.md).
- **Perfis e aviso de tokens:** `Essencial` e `Detalhado` operam de forma passiva sem injetar passos no modelo (**zero tokens adicionais**). O perfil `Diagnóstico` captura payloads completos (com teto de segurança), eventos `PreInvocation`/`PostInvocation` e permite ativar opcionalmente `.agents/rules/agent-control-observability.md`, que consome parte do orçamento de regras do Antigravity (`20.000` tokens) — exigindo aviso explícito antes da ativação.
- **Autorização e segurança:** nenhuma alteração em `.agents/hooks.json` ocorre sem preview prévio e autorização explícita (`authorized === true`). Quando já existe `hooks.json`, é criado backup `.agents/hooks.json.bak` preservando demais hooks do usuário. Symlinks são rejeitados com `lstatSync`, `projectId` é validado por regex estrita e caminhos de script com metacaracteres de shell são bloqueados.

## Consequências
- Cobertura real e verificável de início/término de sessão, delegações, mensagens de ida/volta, ferramentas, fases e arquivos sem eventos inventados.
- `uninstall` remove apenas a chave `"agent-control-observer"` de `.agents/hooks.json`, a regra opcional e o script coletor.

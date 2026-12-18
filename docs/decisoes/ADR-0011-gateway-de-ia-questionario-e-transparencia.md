# ADR-0011 — Gateway de IA, Questionário Adaptativo e Transparência de Escopo (Fase 6)

- Status: Aceito
- Decisão: Executar todas as chamadas HTTPS de IA exclusivamente no processo principal do Electron (`HttpAiGateway` via `fetch` nativo do Node.js, **zero novas dependências npm**), restringir destinos a uma allowlist fixa de origens HTTPS oficiais (`google-gemini`, `openai`, `anthropic` — sem endpoints customizados/SSRF na v1), manter a CSP do renderer com `connect-src 'self'`, persistir apenas configurações não sensíveis em `app_preferences` (`schemaVersion = 3`), exigir divulgação prévia do payload textual exato com `confirmed: true` e suporte a cancelamento antes e durante a requisição (`AbortController`), limitar o questionário adaptativo de 3–10 perguntas **exclusivamente à criação de skills** e adotar edição assistida por instrução direta com diff unificado revisável para **skills e documentos de memória**.

## Contexto
A Fase 6 exige provedores/modelos configuráveis, questionário adaptativo de 3–10 perguntas na criação, geração Markdown com revisão, edição assistida sem questionário e divulgação clara do escopo enviado ao provedor ([roadmap.md](../produto/roadmap.md), [skills-e-editor.md](../interface/skills-e-editor.md), [privacidade.md](../seguranca/privacidade.md)).

Como a exceção de IA externa envia os dados selecionados a terceiros, a arquitetura precisa evitar promessas de processamento exclusivamente local, impedir vazamento de chaves de API para o renderer/SQLite/logs e garantir que nenhuma requisição externa ocorra sem confirmação explícita do usuário.

## Decisão

### 1. Gateway HTTP no processo principal e allowlist fixa de origens
- `HttpAiGateway` (`src/adapters/ai/http-ai-gateway.ts`) roda exclusivamente em `main`, usando `fetch` nativo do Node.js (zero novas dependências npm).
- A CSP do renderer permanece `connect-src 'self'`; o renderer nunca acessa chaves de API nem faz chamadas HTTPS externas.
- Origens HTTPS fixas por provedor (sem URLs arbitrárias nem SSRF):
  - `google-gemini`: `POST https://generativelanguage.googleapis.com/v1/interactions` (`x-goog-api-key`, corpo com `store: false` para optar por não retenção no servidor) e `GET https://generativelanguage.googleapis.com/v1/models`.
  - `openai`: `POST https://api.openai.com/v1/chat/completions` (`Authorization: Bearer`, corpo com `store: false`) e `GET https://api.openai.com/v1/models`.
  - `anthropic`: `POST https://api.anthropic.com/v1/messages` (`x-api-key`, `anthropic-version: 2023-06-01`, `max_tokens: 4096`) e `GET https://api.anthropic.com/v1/models`.
- Limites operacionais: leitura de resposta limitada a `1 MB` (rejeitando payloads maiores antes de acumular em memória), timeout padrão de `60 s` e cancelamento por `requestId` via `AbortController` (com `cancelAll()` no encerramento do app).
- As chaves são lidas apenas via `CredentialStorePort.readSecretInternal(credentialKey)` ([ADR-0010](ADR-0010-biblioteca-de-skills-terminal-e-credenciais.md)) e redigidas (`redactSecret`) em qualquer mensagem de erro.

### 2. Catálogo base de modelos, ID manual e listagem remota sob demanda
- Cada provedor expõe um catálogo base curado (ex.: `gemini-4-hydrogen` como padrão do `google-gemini`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`; `gpt-5.2`, `gpt-5-mini`, `o4-mini`; `claude-sonnet-4-5`, `claude-opus-4-5`, `claude-haiku-4-5`).
- O usuário pode informar um ID de modelo manualmente (validado contra `..`, prefixos `-`/`/` e regex estrita). Prefixos legados descontinuados do Gemini (`gemini-1.5-*`, `gemini-2.0-*`, `gemini-2.5-*`, `gemini-4-argon`) são rejeitados/sinalizados com sugestão de substituição para `gemini-4-hydrogen`.
- `ai:list-models` consulta a API do provedor **somente sob ação explícita e confirmada** do usuário, filtra modelos legados e armazena a lista em cache em `app_preferences` (`ai.discovered_models`).
- `ai.config` em `app_preferences` guarda apenas `{ providerId, model, credentialKey, updatedAt }`, mantendo `schemaVersion = 3` sem segredos no SQLite.

### 3. Transparência de escopo e confirmação explícita
- Os construtores de prompt no domínio puro (`src/core/domain/ai.ts`) são determinísticos e produzem um `AiPromptPackage` contendo `systemInstruction`, `userInput`, `scopeItems` (rótulo, origem e bytes UTF-8) e `totalBytes`.
- Antes de qualquer chamada externa (`ai:list-models`, `ai:generate-skill-questions`, `ai:generate-skill-markdown`, `ai:edit-markdown`), a interface exibe provedor, host HTTPS, modelo, referência de credencial (sem a chave), itens/bytes, nota de privacidade e o texto literal exato de `systemInstruction` e `userInput`.
- O usuário pode cancelar antes do envio ou abortar a requisição em andamento via `ai:cancel`.
- O processo principal rejeita qualquer uma das 4 chamadas externas se `confirmed !== true` (`CONFIRMATION_REQUIRED`), e usa um logger sanitizado que nunca ecoa segredos ou payloads.

### 4. Fluxos de autoria assistida
- **Criação de skill (`AiCreateSkillPanel`):** fluxo em 3 etapas:
  1. Descrição livre + escolha de escopo (`Global` ou `Projeto`) → gate de transparência.
  2. **Questionário adaptativo de 3 a 10 perguntas** (somente na criação; menos de 3 perguntas é rejeitado com `AiOutputValidationError`, mais de 10 é truncado para 10) → gate de transparência.
  3. Revisão de classificação de categoria (10 padrão ou categoria própria sugerida), slug editável e preview Visual/Raw → confirmação e gravação via `O_EXCL` (sem sobrescrita silenciosa).
- **Edição assistida (`AiAssistedEditBar`):** disponível para **skills e documentos de memória**, **sem questionário**. Recebe instrução direta em linguagem natural, exibe o gate de transparência, propõe diff unificado (`computeUnifiedTextDiff`) + preview Visual/Raw e aplica apenas ao estado do editor (preservando a pilha de Undo, sem gravar automaticamente em disco).

### 5. Contratos IPC
- Adição de 7 canais invoke: `ai:get-config`, `ai:set-config`, `ai:list-models`, `ai:generate-skill-questions`, `ai:generate-skill-markdown`, `ai:edit-markdown` e `ai:cancel`.
- Total da ponte IPC: 46 canais invoke + 1 canal push (`47` métodos no `preload`).

## Consequências
- Zero novas dependências npm e `schemaVersion` mantido em `3`.
- Nenhum dado sai da máquina sem revisão explícita do payload literal e confirmação do usuário.
- Suporte a endpoints OpenAI-compatíveis locais/customizados (ex.: Ollama/vLLM) fica fora da v1 para evitar SSRF sem política de rede dedicada.

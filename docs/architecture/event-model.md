# Modelo Canônico de Eventos

Contrato conceitual. Validar campos contra logs reais antes de congelar API interna.

```ts
type CanonicalEvent = {
  id: string;
  schemaVersion: 1;
  source: {
    harness: "antigravity" | "claude-code" | "codex" | "filesystem" | "agent-control";
    adapterVersion: string;
    originalEventType?: string;
    sourcePath?: string;
  };
  projectId: string;
  sessionId?: string;
  occurredAt: string;
  receivedAt: string;
  sequence?: number;
  correlationId?: string;
  causationId?: string;
  actor?: { id?: string; label?: string;
    kind: "agent" | "subagent" | "tool" | "user" | "system" | "unknown" };
  type: string;
  data: Record<string, unknown>;
  fidelity: "native" | "derived" | "inferred";
};
```

## Tipos conceituais
- Sessão: started, updated, completed, failed.
- Agente: started, delegated, message.sent, message.received, completed, failed.
- Ferramenta: started, completed, failed.
- Arquivo: created, modified, deleted, renamed.
- Fase: changed.
- Diagnóstico: informação do adaptador.
- Consumo: `usage.reported`, uma medição por resposta do modelo. Vai para a tabela `usage_records`, não para `events` ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)).

Mensagem:
```ts
type AgentMessage = {
  messageId?: string; fromAgentId?: string; toAgentId?: string;
  direction: "outbound" | "inbound";
  content?: string; summary?: string;
  contentFormat?: "text" | "markdown" | "structured" | "unknown";
  visibility: "full" | "summary" | "metadata-only" | "redacted";
};
```

Ferramenta:
```ts
type ToolInvocation = {
  invocationId?: string; toolName: string; input?: unknown; output?: unknown;
  status: "running" | "succeeded" | "failed" | "unknown";
  startedAt?: string; completedAt?: string;
};
```

Arquivo:
```ts
type FileChange = {
  path: string; change: "created" | "modified" | "deleted" | "renamed";
  previousPath?: string; source: "harness" | "filesystem";
  beforeHash?: string; afterHash?: string;
};
```

Consumo:
```ts
type UsageReport = {
  model?: string;
  inputTokens: number; outputTokens: number;
  cacheReadTokens: number; cacheCreationTokens: number;
};
```
A entrada não inclui o cache. Sem medição da ferramenta não há evento; o consumo nunca é estimado.

## Relações visuais
- Agente → agente: delegação/mensagem, com direção e conteúdo inspecionável.
- Agente → ferramenta: invocação; ferramenta como nó auxiliar.
- Ferramenta → agente: retorno.
- Fase: estado/etapa quando fornecida.
- Arquivo: associação somente se existir relação explícita ou correlação justificável.

## Fidelidade
- `native`: emitido pelo harness ou filesystem.
- `derived`: transformação determinística de dados nativos.
- `inferred`: hipótese; UI deve rotular.
Campo ausente não pode ser preenchido inventando conteúdo. Indisponível é diferente de vazio.

## Deduplicação
Preferir ID nativo. Sem ID, chave determinística com fonte, sessão, sequência e hash do payload. Timestamp isolado não é chave. Persistir eventos fora de ordem e preservar horário de ocorrência e recebimento.

## Privacidade
Ocultação de argumentos/resultados deve ser aplicada antes da persistência quando configurada. O consumo de tokens é só numérico e vale para todos os perfis. O custo é calculado na leitura, com os preços cadastrados pela pessoa, e não é gravado.

# Estratégia de Adaptadores

Cada harness tem eventos, formatos, comandos e capacidades próprios. O core não pode depender de formato específico.

## Responsabilidades
- Detectar instalação/configuração quando confiável.
- Apresentar capacidades reais.
- Solicitar autorização antes de alterar arquivos do harness.
- Configurar/orientar logs estruturados.
- Ler fontes locais documentadas.
- Normalizar eventos.
- Expor diagnóstico, versão e limitações.
- Retomar leitura após reinício.
- Detectar sessões em andamento quando suportado.

## Contrato
`HarnessAdapterPort`, em `src/core/ports/adapter-port.ts`:

| Método | Papel |
|---|---|
| `detect()` | Informa se a ferramenta parece instalada |
| `inspectCapabilities()` | Declara o que ela consegue fornecer |
| `previewConfiguration()` | Mostra o que será lido ou alterado, antes da autorização |
| `applyConfiguration()` | Ativa a integração, só com `authorized: true` |
| `syncProject()` | Lê o que há de novo desde o último cursor |
| `uninstall()` | Desfaz a configuração |
| `handleProjectRelocated()` | Opcional; reage à troca da pasta do projeto |

## Criar um adaptador
1. Estude registros reais da ferramenta e anote a versão. Sem registro real, não declare suporte.
2. Se ela grava transcripts em JSONL, parta de `PassiveTranscriptAdapter` (`src/adapters/harness/transcript/`). `src/adapters/harness/codex/` é um exemplo completo: descoberta de sessões e tradução de linhas.
3. Acrescente o identificador em `src/core/domain/integration.ts` e em `src/core/events/canonical-event.ts`. O typecheck aponta os mapas que faltam.
4. Registre o adaptador em `src/main/bootstrap.ts` e os cinco canais em `src/shared/ipc/channels.ts`.
5. Crie fixtures anônimas em `tests/fixtures/` e cubra retomada, linhas truncadas, tipos desconhecidos e subagentes.
6. Documente fonte, eventos, versão verificada e limitações em `docs/integrations/`.

## Capacidades declaradas
Sessões, agentes/subagentes, delegação, mensagens, ferramentas, fases, comandos, arquivos, sessão em andamento e retomada de cursor. Se ausente, indicar indisponível; nunca simular.

## Logs estruturados
Formato documentado, versionado, incremental e recuperável. O usuário escolhe verbosidade. Nível mais detalhado pode exigir mais tokens do harness; explicar isso antes de configurar.

## Instalação
Mostrar alterações, fazer backup quando aplicável, pedir autorização e oferecer diagnóstico/remoção. Não alterar políticas, permissões ou aprovações do harness.

## Formas de captura
- **Antigravity:** hooks e transcripts, com alteração autorizada de arquivos do projeto ([antigravity.md](antigravity.md)).
- **Claude Code e Codex:** somente leitura dos transcripts locais, sem alterar arquivos ([claude-code.md](claude-code.md), [codex.md](codex.md)).

## Fidelidade
Preservar origem e classificar eventos como nativos, derivados ou inferidos. Não capturar conversas completas por padrão; capturar apenas eventos necessários.

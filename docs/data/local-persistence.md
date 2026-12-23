# Persistência Local

## Princípios
Sem backend próprio; histórico e índices no computador; retenção indefinida por padrão. Contexto e skills são arquivos Markdown. Usuário escolhe memória dentro do projeto ou em pasta central.

## Categorias
| Dado | Armazenamento |
|---|---|
| Projetos/preferências | Índice local |
| Sessões/eventos | SQLite local (`node:sqlite` — [ADR-0005](../decisions/ADR-0005-local-sqlite-persistence.md)) |
| Consumo de tokens | SQLite local, tabela `usage_records`: uma linha por resposta do modelo ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)) |
| Preços por modelo e limites de loop | Preferências locais |
| Mensagens | Local, conforme verbosidade e filtros |
| Mudanças de arquivo | Metadados/hashes; evitar cópias indiscriminadas |
| Contexto | Markdown |
| Skills | Markdown |
| Chaves API | Credential store do SO |

Tecnologia do banco definida como SQLite via `node:sqlite` após prova técnica ([ADR-0005](../decisions/ADR-0005-local-sqlite-persistence.md)).

## Retenção e recuperação
Histórico indefinido por padrão. Expor tamanho, exportação e exclusão explícita; não remover automaticamente. Escritas transacionais, cursor atualizado após persistência, deduplicação, migrações versionadas e recuperação após interrupção.

## Diffs
Registrar caminho, operação, horário e hashes quando disponíveis. Diff exige versões anterior e atual confiáveis. Se versão anterior não existir, informar indisponibilidade; não reconstruir conteúdo inexistente.

## Backup
Permitir exportação/backup local. Sync remoto não faz parte do escopo.

> A política técnica de retenção indefinida, limite de varredura analítica (`25.000` eventos com `isTruncated`), inspeção de tamanho (`sqlite`/`-wal`/`-shm`), exportação segura (`.md` e `.json` em streaming) e exclusão transacional explícita de sessões está registrada em [ADR-0012](../decisions/ADR-0012-analytical-history-comparison-and-retention.md).

Excluir uma sessão ou um projeto apaga também o consumo. Unir dois projetos o preserva. A exportação `.json` traz os eventos, sem o consumo. O relatório de comparação traz os totais.

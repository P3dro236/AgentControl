# ADR-0002 — Memória Operacional em Markdown

- Status: Aceito
- Decisão: contexto e skills serão arquivos Markdown locais.

## Contexto
Instruções e decisões precisam sobreviver entre sessões e ser portáveis entre harnesses; o usuário pode versionar os documentos com o projeto.

## Decisão
Agent Control cria diretórios; harness analisa o projeto e cria/atualiza documentos após confirmação. Usuário escolhe pasta dentro do projeto ou central.

## Consequências
Arquivos legíveis/versionáveis; harness é responsável pelo conteúdo; editor preserva Raw; agentes consultam e atualizam contexto relevante.

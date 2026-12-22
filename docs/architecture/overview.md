# Arquitetura — Visão Geral

## Estilo
Monólito modular local. UI, core, adaptadores e serviços locais pertencem a um único aplicativo. Sem microsserviços ou backend hospedado.

## Contexto
```mermaid
flowchart LR
 H[Harness] -->|log estruturado| A[Adaptador]
 FS[Sistema de arquivos] --> W[File watcher]
 A --> N[Normalizador]
 W --> N
 N --> C[Core de eventos]
 C --> P[(Persistência local)]
 P --> UI[React UI]
 UI --> G[Grafo e inspeção]
 UI --> M[Memória Markdown]
 UI --> S[Skills]
 S --> T[Terminal local]
 UI -. conteúdo selecionado .-> AI[API externa opcional]
```

## Módulos
- **Projects:** registro, descoberta e configuração por projeto.
- **Integration Manager:** instalação/configuração autorizada dos adaptadores e diagnóstico.
- **Ingestion:** leitura incremental de fontes locais.
- **Adapters:** tradução de formatos específicos para eventos canônicos.
- **Event Core:** validação, correlação, deduplicação e roteamento.
- **File Observer:** mudanças no filesystem independentemente do harness.
- **Session Graph:** projeção de eventos em nós/arestas.
- **History/Analytics:** consulta, métricas e comparação.
- **Context Manager:** estrutura Markdown, onboarding e verificação.
- **Skills Manager:** biblioteca, escopos, editor e terminal.
- **AI Gateway:** provedores externos opcionais.
- **Persistence:** índices e eventos locais.

## Fluxo
1. Harness escreve eventos estruturados.
2. Adaptador lê e valida fonte.
3. Normalizador converte campos conhecidos e mantém proveniência.
4. Core associa projeto/sessão/agente/ferramenta.
5. Persistência grava antes da atualização visual.
6. UI atualiza grafo e painéis.
7. File watcher produz eventos independentes; correlação só quando sustentada por evidência.

## Regras arquiteturais
- Adaptadores não importam UI.
- UI não lê logs diretamente.
- Serviços locais restringem acesso a caminhos necessários.
- Eventos têm ID estável ou chave de deduplicação.
- Dados nativos, derivados e inferidos são distinguidos.
- Falha de adaptador não pode corromper histórico.
- Captura com janela fechada depende de mecanismo local confiável.

## Estrutura sugerida
```text
src/
  main/
  preload/
  app/
  modules/{projects,monitoring,graph,history,files,context,skills,settings}/
  core/{domain,events,ports,use-cases}/
  adapters/{harness/{antigravity,claude-code,codex},ai}/
  infrastructure/{filesystem,persistence,process,credentials}/
  shared/{components,ipc,types,utils}/
docs/
```
Runtime desktop (Electron + `electron-vite`) e banco local (SQLite via `node:sqlite`) definidos em [ADR-0004](../decisions/ADR-0004-desktop-runtime-and-ipc.md) e [ADR-0005](../decisions/ADR-0005-local-sqlite-persistence.md).

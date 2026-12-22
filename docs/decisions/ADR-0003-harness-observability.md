# ADR-0003 — Observabilidade via Harness

- Status: Princípio aceito; mecanismo técnico pendente por integração.
- Decisão: logs estruturados configurados no harness, complementados por file watcher.

## Contexto
É necessário acompanhar delegação, mensagens, ferramentas e fases sem inventar relações ou controlar o harness.

## Decisão
Adaptador configura/orienta o harness mediante autorização. Agent Control lê localmente, normaliza e persiste. Eventos de arquivo também podem vir do filesystem.

## Consequências
Capacidades variam por integração; verbosidade pode aumentar tokens; eventos ausentes são indisponíveis, não simulados. Antigravity precisa de prova técnica.

# ADR-0001 — Arquitetura Inicial

- Status: Aceito
- Decisão: monólito modular local; React + TypeScript.

## Contexto
O produto integra fontes locais, observa arquivos, mantém histórico e oferece UI desktop. Não há necessidade de serviços independentes ou infraestrutura remota.

## Decisão
Separar UI, core, adaptadores e infraestrutura local. Windows/Linux são alvos. Angular foi substituído por React.

## Consequências
Menor complexidade operacional; limites modulares precisam ser respeitados. Runtime desktop e banco permanecem pendentes. Docker não é requisito.

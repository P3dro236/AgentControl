# Pending and Deferred Items

Open work is in the [roadmap](roadmap.md) and in [TODO.md](../../.agent-control/TODO.md) (in Portuguese). This page holds the deferred items and the limits of the product.

## Deferred or out of scope
| Item | State |
|---|---|
| Skill performance metrics | Deferred |
| Animated replay of old sessions | Out of scope |
| Mobile interface | Out of scope |
| General agent terminal | Out of scope; the skills terminal remains |
| Managing harness permissions | Out of scope |
| Backend, account, telemetry, sync or remote collaboration | Out of scope |
| Starting sessions or sending tasks to harnesses | Out of scope; the [cross-harness handoff](cross-harness-handoff.md) was archived |

## Open technical decisions
- Continuous capture with the interface closed.
- Correlating delegation when native IDs are missing.

## Rules
1. Do not assume support without evidence.
2. Do a technical proof before choosing a structural dependency.
3. Record relevant decisions in an ADR.
4. Mark missing events as unavailable.
5. Label inferences and preserve provenance.
6. Do not include a deferred item without an explicit decision.

# Operational Context in Markdown

## Goal
Persistent memory that humans and agents can read: architecture, decisions, state, tasks, findings and pending items. Do not store full conversations.

## Location chosen by the user
1. Inside the project, in `.agent-control/`, to be versioned with the code.
2. The Agent Control central folder, outside the repository (`<dataDir>/memory/projects/<projectId>/`, per [ADR-0009](../decisions/ADR-0009-operational-memory-editor-and-consistency.md)). The developer's global context lives in `<dataDir>/memory/global/`.

## Initial structure
```text
.agent-control/
  README.md
  PROJECT_CONTEXT.md
  ARCHITECTURE.md
  CURRENT_STATE.md
  DECISIONS.md
  TODO.md
  design/
    DESIGN_SYSTEM.md
    UI_UX.md
  logs/
    activity.md
```
Design files are only needed when they apply. Per [ADR-0009](../decisions/ADR-0009-operational-memory-editor-and-consistency.md), the **7 minimum files required** to finish onboarding are `README.md`, `PROJECT_CONTEXT.md`, `ARCHITECTURE.md`, `CURRENT_STATE.md`, `DECISIONS.md`, `TODO.md` and `logs/activity.md`; `AGENT_INSTRUCTIONS.md`, `IMPLEMENTATION_HISTORY.md`, `design/DESIGN_SYSTEM.md` and `design/UI_UX.md` are recognized as complementary/conditional.

## Onboarding
1. The user selects a project.
2. Agent Control creates folders; it does not invent content.
3. The app shows the absolute path and generates a prompt with that path.
4. The user sends the prompt to the harness.
5. The harness inspects the existing code and documentation.
6. The harness proposes what to create/change and asks for confirmation.
7. The harness creates/updates Markdown.
8. Agent Control checks that the minimum files are present and finishes onboarding.

## Instructions for the harness
- Read the existing code, configuration and documentation.
- Do not overwrite valid information without comparing it.
- Separate facts, explicit decisions, hypotheses and doubts.
- Do not invent technologies, requirements or behavior.
- Consult the documents before future tasks.
- Update CURRENT_STATE, TODO and DECISIONS after relevant changes.
- Keep files concise and useful.

## Updates
These are the responsibility of the agent/harness. Agent Control provides the structure, prompt, editor and checks; it does not write project knowledge on its own.

## Editor and AI
Visual editor by default; Raw through the three-dot menu. Copy always returns raw Markdown. Assisted editing receives an instruction, reads only the selected context and shows a diff/preview before saving.

## Consistency
Diagnose missing paths, diverging commands, outdated dependencies/technologies and documentation that seems incompatible with the code. Do not fix anything automatically without approval.

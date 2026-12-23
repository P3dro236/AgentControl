# Skills and Editor

## Categories
Architecture, Backend, Frontend, UI/UX, Design, Testing & QA, DevOps, Security, Documentation and Workflow. If none fits, the AI can suggest a category of its own. Structure: category/skill-folder/SKILL.md.

## Scopes
- Global.
- Specific project.
On creation, the user chooses the scope. The library allows moving a skill from global to project or from project to global. Explain whether the operation copies or moves; never lose data silently.

## Creation with AI
Free description → adaptive questionnaire with 3 to 10 questions → classification → Markdown generation → preview/edit → confirmation → save. The questionnaire is used only on creation. Editing receives a direct instruction and proposes a diff.

## Editor
Inspired by VS Code: tree on the left, tabs, central editor, visual preview by default, Raw mode in the three-dot menu, save and undo/redo. The visual mode must not show Markdown markers. Copy always copies raw Markdown.

## Terminal
Real terminal for installation/management, including `npx skills add`. The user can use any source/repository. Show the full command; execution is local and the user's responsibility.

## Operations
Create, edit, duplicate, delete, import, export, move between scopes and install by command.

## Conflicts
Detect name/path collisions and flag likely duplicates. Do not promise perfect semantic resolution. Never overwrite silently.

> The technical decisions on paths (`<dataDir>/skills/global/` and `<project.rootPath>/.agents/skills/`), compatibility with `npx skills add`, the real terminal and the credential store are recorded in [ADR-0010](../decisions/ADR-0010-skills-library-terminal-and-credentials.md). The decisions on the AI gateway, the adaptive questionnaire with 3–10 questions and diff-assisted editing (for skills and memory documents) are recorded in [ADR-0011](../decisions/ADR-0011-ai-gateway-questionnaire-and-transparency.md).

# Experience and Visualization

## Direction
Desktop interface inspired by the organization of harnesses such as Claude, Antigravity and Codex. The center of the experience is the execution flow, not a generic dashboard.

## Navigation
Monitoring as the home screen; projects as the central unit; switching between projects/sessions; history on the side; a collapsible menu on the right with Skills, files/context, skill creation and settings.

## Graph
- Agents/subagents as the central nodes.
- Messages sent and received as directional connections that can be inspected.
- Tools as small auxiliary nodes connected to the agent that called them.
- Phases/status visible without competing with messages.
- Animations indicate activity, forwarding and return.
- The graph remains after completion.
- Selecting an agent opens a side panel with messages, tools, files and history.

## Usage and loops
- Each agent shows new tokens, its share of the total and, with a price entered, the estimated cost. A bar repeats the share.
- The graph's **Usage** button opens a panel in place of the inspector, covering only the open session: total, suspected loops, agents, steps that used the most, models and timeline. Turns appear when the whole conversation is open.
- The main number is new tokens (input, output and cache write). Cache that is re-read appears separately, with an explanation.
- The **Usage** tab shows the total of all sessions: today, 7 days, 30 days, all time or chosen dates, across all projects or only the current one. It has a chart per day (per month for long periods, with an equivalent table) and a breakdown by tool, model, project and conversation. Clicking a conversation opens it in the graph.
- Clicking a loop opens the timeline at its first event, in the session of the agent that repeated itself. The stretch is marked by color, border and icon.
- Run comparison shows tokens, cost and loops side by side, including subagents.
- Prices and thresholds are in **Settings > Usage and Loops** ([ADR-0015](../decisions/ADR-0015-token-usage-and-loop-detection.md)).

## Configurability
Prototype several layouts with the same data model. The user chooses the visualization in the settings (persisted in `app_preferences`). Implemented modes ([ADR-0007](../decisions/ADR-0007-graph-engine-and-layouts.md)): **Hierarchical** (delegation) and **Radial** (tool hub). Compare the legibility of delegation, request/response, tool association, performance and inspection.

## States
- Active: canvas updated in real time.
- No agents: dimmed canvas and visible side history.
- Completed: graph preserved.
- Incomplete data: show it as unavailable without inventing anything.

## Files
Project tree, list of changes and a diff when versions exist ([ADR-0008](../decisions/ADR-0008-file-tree-and-diffs.md): 256 KB limit, binary detection, tracked removal and explicit unavailability without Git/`HEAD`). File system events must be distinguishable from harness events. Commands can be expanded in full or shown summarized.

## Palette
- Obsidian `#0E0F0E`
- Mineral paper `#ECECE7`
- Terracotta `#D96B43`
- Surface `#161816`
- Mineral gray `#868A83`

Technical, minimalist dark theme with functional contrast. Avoid generic AI gradients/glows.

## Motion
Animations for activity and feedback, without hurting smoothness. Incremental updates; respect `prefers-reduced-motion`.

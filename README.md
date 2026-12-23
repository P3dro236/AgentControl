<div align="center">
  <img src="build/icon.png" alt="Agent Control icon" width="112" height="112" />
  <h1>Agent Control</h1>
  <p><strong>See what your coding agents are doing.</strong></p>
  <p>
    A free, open source desktop app to follow Claude Code, Codex and Antigravity.<br />
    Everything stays on your computer.
  </p>
  <p>
    <a href="#install">Install</a> ·
    <a href="#first-steps">First steps</a> ·
    <a href="#use">Use</a> ·
    <a href="#privacy">Privacy</a> ·
    <a href="#common-problems">Common problems</a> ·
    <a href="#contribute">Contribute</a>
  </p>
</div>

![Graph of a Claude Code session with a main agent and three subagents](docs/assets/screenshots/graph-dark.png)

When an agent calls other agents, it becomes hard to know who did what, which command failed and which files changed. Agent Control reads the records these tools already write and builds a map of the session, while it happens or afterwards.

- **Graph** of agents and subagents, with messages, tools and errors.
- **Token usage** per agent, estimated cost and a warning about suspected loops.
- **Changed files** and the diff of each one.
- **History** with duration, failures and comparison between sessions.
- **Memory and skills** in Markdown, to give agents context.

The interface is available in English and Portuguese, in dark and light themes. The images in this README use made-up projects.

## Supported tools

| Tool | How it is read | What changes in your project |
|---|---|---|
| Claude Code | Local session records | Nothing |
| Codex | Local session records | Nothing |
| Antigravity | Local records and hooks | Creates or updates `.agents/hooks.json`, with a preview and your authorization |

Reading does not use tokens. The only exception is an optional Antigravity rule, turned off by default.

## Install

There is no ready-made installer to download yet. For now, you build your own from the code with three commands.

**You need:** 64-bit Windows 10 or 11, [Node.js](https://nodejs.org/) 22.15 or later and [Git](https://git-scm.com/).

1. Download the code and the dependencies:

   ```bash
   git clone https://github.com/P3dro236/AgentControl.git
   cd AgentControl
   npm install
   ```

2. Build the installer:

   ```bash
   npm run dist:installer
   ```

3. Open the `AgentControl-<version>-setup.exe` file in the `release` folder. It installs only for your user and creates the shortcuts.

The executable is not digitally signed, so Windows may show a SmartScreen warning. To continue, choose **More info** and **Run anyway**.

<details>
<summary>Other ways to run it</summary>

| Format | Command | When to use it |
|---|---|---|
| ZIP | `npm run dist:zip` | Without installing. Extract it to a permanent folder and open `Agent Control.exe` |
| Single file | `npm run dist:portable` | To carry on a USB drive. It takes longer to open, because it extracts itself every time |
| Straight from the code | `npm run dev` | To try it out or develop |

**Linux:** use `npm run dev`. There is no ready-made package yet, and the app has been tested less on this system.

</details>

**Update:** close the app, run `git pull`, `npm install` and `npm run dist:installer`, and open the new installer. Your data is kept, even if you uninstall.

## First steps

1. **Add a project.** Under **Projects**, click **Add** and choose the folder where you use the agent.
2. **Turn on capture.** Open **Settings** (`Ctrl+.`), go to **Capture & Detail** and select the tool.
3. **Choose the level of detail:**

   | Profile | What it stores |
   |---|---|
   | **Essential** | Agents, tools and files, without the message text |
   | **Detailed** | Also summaries of messages and tool use |
   | **Diagnostic** | Also the full content available in the records |

   The default is Essential. To read the conversations on the map, choose **Detailed**.
4. **Authorize.** Click **Review access** (for Antigravity, **Review changes**), check what will be read or changed, tick the authorization and click **Authorize and configure**.
5. **Use the agent as usual.** The session appears in the sidebar within a few seconds. Recent sessions from that project are imported too.

Repeat steps 2 to 4 for each tool you use. The authorization applies per project.

## Use

### Follow a session

Select the session in the sidebar. Each card is an agent, and the lines show requests and responses. Click a card to see messages, tools and files.

![Selected subagent, with the response it sent to the main agent](docs/assets/screenshots/agent-inspector.png)

Drag the background to move the map and use the mouse wheel to zoom. The **Live** button pauses and resumes capture.

### See how much each agent used

Each card shows the agent's new tokens and its share of the total. Click **Usage**, in the graph toolbar, to open the details of that session: agents, steps that used the most and suspected loops, such as the same file edited several times with the same error. Clicking a loop takes you to the moment it started.

![Graph with each agent's tokens and the usage panel with two suspected loops](docs/assets/screenshots/usage-loops.png)

The **Usage** tab adds up all sessions, by period and by project.

![Usage tab with the seven-day total, a chart per day and the breakdown by tool, model and project](docs/assets/screenshots/usage-total.png)

- **New tokens** are input, output and cache write. Context re-read from the cache appears separately, because it grows with the length of the conversation.
- **Cost is an estimate** and only appears after you enter the prices of each model in **Settings > Usage and Loops**. The prices in the images are made up.
- A loop is a guess. If you get too many or too few warnings, adjust the thresholds in the same place.
- If the tool did not record usage, the session shows "no data".

### Check what changed

**Files & Diffs** lists the project's changes and compares each file with the last commit. The `harness` label means the change was recorded by the tool itself. The diff requires a Git repository.

![Diff of a file changed by an agent](docs/assets/screenshots/files-diff.png)

### Compare and export

**History** brings together duration, failures and tool use. There you can compare two sessions, search events, export a Markdown report or a JSON backup, and delete sessions.

![History with duration, failures and use per tool](docs/assets/screenshots/history-metrics.png)

### Give agents context

**Memory** keeps in Markdown what an agent needs to know about the project: goal, architecture, decisions and pending items.

1. Click **Onboarding** and create the folder structure.
2. Copy the prompt and send it to your agent, which analyzes the project and proposes the content.
3. Review and edit the files in the app.

The files live in `.agent-control/`, inside the project, or in a central folder outside it.

![Memory editor with the project context](docs/assets/screenshots/memory-editor.png)

### Create skills

**Skills** organizes reusable instructions, per project or for all of them. You can write from scratch, import, install with `npx skills add` in the built-in terminal or use **Create with AI**: describe the goal, answer 3 to 10 questions and review the result before saving.

![Questions from the skill creation assistant](docs/assets/screenshots/skills-ai-questions.png)

The terminal runs real commands with your user's permissions. Only install skills you trust.

## Set up AI (optional)

Capture and history work without any key. You only need one to create skills and edit text with AI.

1. In **Settings**, open **Credentials (OS)** and save your Google Gemini, OpenAI or Anthropic key.
2. In **AI Provider**, choose the provider, the model and the credential, and save.

Before each request, the app shows the destination and the exact text, and waits for your confirmation. The provider may charge for usage.

## Appearance and language

In **Settings**, open **Appearance & General** to change the theme, the language and the graph layout.

![Graph in the light theme](docs/assets/screenshots/graph-light.png)

## Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+1` to `Ctrl+7` | Switch tabs |
| `Ctrl+B` | Show or hide the projects |
| `Ctrl+.` | Open the settings |
| `Ctrl+S` | Save the file being edited |
| `Esc` | Close the panel |

## Privacy

- No account, telemetry or server. Capture works without internet.
- The data stays in a local database. On Windows, in `%APPDATA%\agent-control\data`.
- AI keys are encrypted by the operating system and are not shown on screen again.
- Keys and passwords in known formats are hidden before anything is written. Recognition is not foolproof, so prefer the Essential profile for sensitive projects.

More in [Privacy and trust boundaries](docs/security/privacy.md).

## Common problems

**No session appears.** Check that the project folder is the same one where the agent was opened, or a folder above it, and that the tool is turned on in **Capture & Detail**. Then click **Sync now**.

**The project folder moved.** Use **Change folder** in the integration panel. The history is kept.

**Messages have no text.** The profile is set to Essential. Switch to Detailed. The change applies to the next messages.

**A finished session still shows as running.** Claude Code and Codex do not record the end of a session. The app infers it after 2 to 15 minutes without activity.

**The diff is not available.** The project must be a Git repository with at least one commit, and the file must be text and up to 256 KB.

Still stuck? Open an [issue](https://github.com/P3dro236/AgentControl/issues) with the app version, the tool and the steps. Remove personal data from images and records.

## Contribute

The project is open to code, tests, translations and ideas. Development happens on the [`staging`](https://github.com/P3dro236/AgentControl/tree/staging) branch, which shows what is left to do and where to start. Also read the [contribution guide](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md), which has the context for people who code with AI.

## License

[MIT](LICENSE)

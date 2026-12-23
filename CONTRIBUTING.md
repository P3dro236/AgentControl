# How to contribute

Fixes, tests, documentation, translations and new features are welcome. For large or architectural changes, open an [issue](https://github.com/P3dro236/AgentControl/issues) first so we can agree on the direction.

## Set up the environment

You need Node.js 22.15 or later and Git. No C++ or Rust compiler is required.

```bash
git clone https://github.com/<your-username>/AgentControl.git
cd AgentControl
git switch staging
npm install
npm run dev
```

The app opened by `npm run dev` uses your user's local profile. To test with a separate database, set `AGENT_CONTROL_DATA_DIR` to an empty folder. This variable does not separate the single-instance lock, so close the installed app first.

Details are in [docs/operations/development-and-build.md](docs/operations/development-and-build.md).

## Where to help

The [README on `staging`](https://github.com/P3dro236/AgentControl/blob/staging/README.md) lists what is left to do, what is left to test and the entry files for each area. If you use an AI agent, start with [AGENTS.md](AGENTS.md), which Codex and others read on their own and which Claude Code receives through `CLAUDE.md`.

## Workflow

1. Fork the repository and create your branch from `staging`: `feat/...`, `fix/...`, `docs/...`, `test/...` or `refactor/...`.
2. Make small commits that follow [Conventional Commits](https://www.conventionalcommits.org/en/), such as `fix(graph): keep the selection when switching layouts`. Write the message in English.
3. Validate:
   ```bash
   npm run lint
   npm run typecheck
   npm run test
   npm run build
   ```
4. Open the pull request against `staging`. State the problem, the solution and how to test it. A visual change needs before and after images.

The code and architecture rules are in [AGENTS.md](AGENTS.md) and apply to people too.

## Personal data and secrets

The repository is public, and agent transcripts often contain paths, code excerpts and keys. Before you send a fixture, a log or a screenshot, replace everything with made-up data. Do not send `.sqlite` databases, `.env` or `.agents/hooks.json`.

If you find a security flaw, do not publish the details in an issue. Open an issue without details and ask for contact.

## Publish from `staging` to `main`

This part is for the project maintainer.

`main` presents the product and `staging` guides developers, so each has its own `README.md`. The pull request does not come straight from `staging`, because it would carry the technical README along:

```bash
git fetch origin
git switch -c release/<topic> origin/staging
git merge --no-commit --no-ff origin/main
git checkout origin/main -- README.md
```

If the merge reports a conflict in another file, resolve it. Update the product README if something visible changed, commit, and open the pull request against `main`. Use a merge commit, not a squash, so that both branches keep a shared history.

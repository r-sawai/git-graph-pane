# AGENTS.md

Reply to the user in Japanese.

## What this is

A Claude Code mod (plugin with a hooks module) that shows the commit graph of the session's repository in a pane (`git log --graph`). The name is from its first version, which listed worktrees. It is independent of `violet-ridge`.

| File | Role |
| --- | --- |
| `.claude-plugin/plugin.json` | Manifest; bump `version` on every change you ship |
| `.claude-plugin/marketplace.json` | Lets `claude plugin marketplace add r-sawai/worktree-pane` find it |
| `hooks/hooks.json` | `{ "modules": ["./register.tsx"] }` |
| `hooks/register.tsx` | Everything: git calls, refresh, `/gitgraph`, the pane's render |

## How it works

- `refresh($)` runs `git rev-parse --show-toplevel` in `$.session.cwd()`, then `git branch --show-current`, `git remote`, and `git log --graph -n80 [--all]` with a format that puts `\x1e` before the commit's fields and `\x1f` between them. Everything before `\x1e` on a line is the graph; lines without it are graph-only rows. It keeps one module-level `view` and calls `$.ui.invalidate('ui.render')`.
- The render colors the graph per lane (git draws lane n at column 2n) and renders each line as one mono `Text` with nested colored `Text` runs.
- Refs are remote when they start with a remote's name (local branches can contain `/`).
- Refresh triggers: `session.start`, `turn.complete`, `tool.call` for tools in `REFRESH_AFTER`, a 60 s clock, the buttons, `/gitgraph`.
- The first refresh that finds a repository opens the pane (`autoOpened`). An unasked open is drawn only from 144 columns (110 once the person opened it themselves); below that it waits undrawn.

## Constraints

- The `claude` on PATH is an old CLI (2.1.289). Its validator rejects a mod that hooks events it does not know, and event names must be string literals. Stick to `session.start`, `turn.complete`, `tool.call`, `command.run`, `ui.render`.
- The module has no Node or DOM. Use `$.process.run`, `$.clock`, `$.session`.

## Checks

```
npx -y -p typescript@5 tsc -p . --noUnusedLocals
claude plugin validate .
```

`.claude-plugin/types/` (gitignored) holds the engine's type files; copy it from a loaded dev mod if missing.

## Ship

1. Bump `version` in `.claude-plugin/plugin.json`.
2. Commit and push to `main`.
3. `claude plugin marketplace update worktree-pane` then `claude plugin update worktree-pane@worktree-pane`.

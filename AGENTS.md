# AGENTS.md

Reply to the user in Japanese.

## What this is

A Claude Code mod (plugin with a hooks module) that shows the commit graph of the session's repository in a pane, drawn as SVG lanes. Its first version (as `worktree-pane`) listed worktrees.

| File | Role |
| --- | --- |
| `.claude-plugin/plugin.json` | Manifest; bump `version` on every change you ship |
| `.claude-plugin/marketplace.json` | Lets `claude plugin marketplace add r-sawai/git-graph-pane` find it |
| `hooks/hooks.json` | `{ "modules": ["./register.tsx"] }` |
| `hooks/register.tsx` | git calls, refresh, `/gitgraph`, the pane's render |
| `hooks/graph.ts` | Pure lane layout (`layout`) and one row's SVG (`rowSvg`) |
| `hooks/age.ts` | Pure relative times in Japanese (`shortAge`, `sinceFetch`) |
| `tests/graph.mjs` | Tests for the pure modules |

## How it works

- `refresh($)` runs `git rev-parse --show-toplevel` in `$.session.cwd()`, then `git branch --show-current`, `git rev-parse HEAD`, and `git log --decorate=full --topo-order -n80 [--all]` with `%H %P %D %s %an %ct` joined by `\x1f`. It keeps one module-level `view` and calls `$.ui.invalidate('ui.render')`.
- `layout()` assigns lanes from parents (children first). Each row gets the commit's lane, the edges of its top half (lines arriving or merging into the dot) and of its bottom half (lines leaving, branching to other parents). `rowSvg()` draws one row `ROW_H` px tall, so the rows stack into one continuous graph.
- Each row is a Box: the row's Svg, ref pills (a Box with a translucent background), the subject, then author, age and hash. Only desktop and mobile draw Svg; the terminal gets a colored ● instead.
- Ages are computed from `%ct` and the engine clock, not taken from `%cr`, whose wording follows the git locale. For the same reason, an empty repository is detected by `git rev-parse HEAD` failing, not from stderr.
- Refs use full Git namespaces to distinguish remote branches, local branches and tags.
- The Fetch button (`fetchAll`) runs `git fetch --all --prune` and then refreshes; nothing else fetches, so remote refs are as of the last fetch.
- Refresh triggers: `session.start`, `turn.complete`, `tool.call` for tools in `REFRESH_AFTER`, a 60 s clock, the buttons, `/gitgraph`.
- The first refresh that finds a repository opens the pane (`autoOpened`). An unasked open is drawn only from 144 columns (110 once the person opened it themselves); below that it waits undrawn.

## Constraints

- The audience is Japanese: everything the person sees in the pane is in Japanese. Code, comments and this file stay in English.

- Older Claude Code CLIs reject a mod that hooks events they do not know, and event names must be string literals. Stick to `session.start`, `turn.complete`, `tool.call`, `command.run`, `ui.render`.
- The module has no Node or DOM. Use `$.process.run`, `$.clock`, `$.session`.
- An Svg whose source changes may blink; keep each row's source stable when nothing changed.

## Checks

```
npx -y -p typescript@5 tsc -p . --noUnusedLocals
node --test tests/graph.mjs   # Node 22.18 or newer
claude plugin validate .
```

`.claude-plugin/types/` (gitignored) holds the engine's type files; copy it from a loaded dev mod if missing.

## Ship

1. Bump `version` in `.claude-plugin/plugin.json`.
2. Commit and push to `main`.
3. `claude plugin marketplace update git-graph-pane` then `claude plugin update git-graph-pane@git-graph-pane`.

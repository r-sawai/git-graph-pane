# git-graph-pane

A Claude Code mod: a pane beside the chat showing the commit history of the session's repository as a graph: each branch a colored lane, commits as dots, merges and branch-offs as curves.

Each commit shows:

- its dot on its lane (a ring for the commit you have checked out)
- branches and tags on it as pills: a green check for the checked-out branch, blue branch icons for local branches, red clouds for remote branches and yellow tag icons for tags
- the subject, then the author, how long ago, and the short hash

On the terminal, which draws no SVG, each row starts with a plain colored dot instead.

The leftmost lanes prioritize `main`, `master`, `dev` and `develop`, in that order, when their tips are visible. Branches under `dev/` come next in alphabetical order, including remote branches such as `origin/dev/api`. Each follows the first parent until it joins a higher-priority branch. Local branches take precedence over remote copies. Commit order stays unchanged.

Rows show up to two labels, with a +N count for additional refs. The checked-out branch has priority. On desktop and mobile, lane spacing shrinks at 7, 13 and 21 lanes. At 13 lanes, rows show one label and omit the author. At 21 lanes, they also omit the hash. The commit age stays visible.

The pane shows the latest 80 commits. From left to right, the toolbar shows a download arrow, a circular arrow and a branch. The download arrow changes to dots while fetching. A single green line indicates current-branch mode on desktop and mobile. **Fetch** runs `git fetch --all --prune` so the remote branches are as on the server (the pane never fetches by itself), **Refresh** rereads the history, and a third switches between all branches and the current branch only.

The pane opens by itself the first time the session is found inside a git repository. `/gitgraph` opens it again after you close it. It refreshes when a session starts, after each turn, after a command or worktree tool runs, once a minute, and on its Refresh button.

An unasked pane is only drawn on a wide enough window (144 columns, or 110 once you have opened it with `/gitgraph`). On a narrower window, use `/gitgraph`.

## Install

```
claude plugin marketplace add r-sawai/git-graph-pane
claude plugin install git-graph-pane@git-graph-pane --scope user
```

## Update

```
claude plugin marketplace update git-graph-pane
claude plugin update git-graph-pane@git-graph-pane
```

## License

MIT. This is a personal project, provided as is, without support.

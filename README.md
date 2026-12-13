# worktree-pane

A Claude Code mod: a pane beside the chat showing the commit history of the session's repository as a graph, like `git log --graph --all`.

Each commit shows:

- its lane in the graph, colored per lane
- the short hash
- branches and tags on it: the checked-out branch in bold green, other local branches in blue, remote branches in red, tags in yellow
- the subject, and how long ago it was committed

The pane shows the latest 80 commits. A button switches between all branches and the current branch only.

The pane opens by itself the first time the session is found inside a git repository. `/gitgraph` opens it again after you close it. It refreshes when a session starts, after each turn, after a command or worktree tool runs, once a minute, and on its Refresh button.

An unasked pane is only drawn on a wide enough window (144 columns, or 110 once you have opened it with `/gitgraph`). On a narrower window, use `/gitgraph`.

## Install

```
claude plugin marketplace add r-sawai/worktree-pane
claude plugin install worktree-pane@worktree-pane --scope user
```

## Update

```
claude plugin marketplace update worktree-pane
claude plugin update worktree-pane@worktree-pane
```

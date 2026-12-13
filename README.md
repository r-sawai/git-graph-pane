# worktree-pane

A Claude Code mod: a pane beside the chat listing the git worktrees of the session's repository.

Each row shows:

- ● for the worktree the session is in, ○ for the others
- the branch, or `detached <sha>`
- `clean`, or what is pending: `±n` files changed, `↑n` ahead / `↓n` behind its upstream, `locked`, `missing`
- the worktree's folder

The pane opens by itself the first time the session is found inside a git repository. `/worktrees` opens it again after you close it. It refreshes when a session starts, after each turn, after a command, edit or worktree tool runs, once a minute, and on its Refresh button.

An unasked pane is only drawn on a wide enough window (144 columns, or 110 once you have opened it with `/worktrees`). On a narrower window, use `/worktrees`.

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

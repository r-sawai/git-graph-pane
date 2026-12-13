// worktree-pane: the git worktrees of the session's repository, in a pane
// beside the chat. Each row: the branch (or a detached commit), how many files
// are changed, how far it is ahead of or behind its upstream, and its folder.
// The one the session is in is marked. Refreshed when a session starts, after
// each turn, after a command or worktree tool runs, once a minute, and on the
// pane's Refresh button.

import type { EngineInterface, Register } from 'claude-code'

const PANE = 'worktrees'
const TITLE = 'Worktrees'
const COMMAND = 'worktrees'
// Tools that can add, move or remove a worktree, or change one's files.
const REFRESH_AFTER = new Set(['Bash', 'PowerShell', 'EnterWorktree', 'ExitWorktree', 'Edit', 'Write'])
// At most this many worktrees get a status read (one git call each).
const MAX_STATUS = 20

type Tree = {
  path: string
  branch?: string // short name; absent when detached
  head: string // short commit
  isBare: boolean
  isLocked: boolean
  isPrunable: boolean
  changed?: number // files changed or untracked
  ahead?: number
  behind?: number
}

type View =
  | { kind: 'none'; why: string } // not a repository, or git failed
  | { kind: 'trees'; repo: string; here: string; trees: Tree[]; at: number }

let view: View = { kind: 'none', why: 'Reading…' }
let refreshing = false
let again = false
// The pane opens by itself once, the first time a refresh finds a repository
// (at the start, or later when the session moves into one). A pane the person
// then closes stays closed until they ask for it.
let autoOpened = false

// Windows paths come back from git with forward slashes; compare them as such,
// case aside.
const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
const base = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? p

function parseList(out: string): Tree[] {
  const trees: Tree[] = []
  for (const block of out.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/).filter(Boolean)
    if (!lines.length) continue
    const t: Tree = { path: '', head: '', isBare: false, isLocked: false, isPrunable: false }
    for (const line of lines) {
      const [key, ...rest] = line.split(' ')
      const value = rest.join(' ')
      if (key === 'worktree') t.path = value
      else if (key === 'HEAD') t.head = value.slice(0, 7)
      else if (key === 'branch') t.branch = value.replace(/^refs\/heads\//, '')
      else if (key === 'bare') t.isBare = true
      else if (key === 'locked') t.isLocked = true
      else if (key === 'prunable') t.isPrunable = true
    }
    if (t.path) trees.push(t)
  }
  return trees
}

async function readStatus($: EngineInterface, t: Tree) {
  if (t.isBare || t.isPrunable) return
  try {
    const r = await $.process.run(['git', '-C', t.path, 'status', '--porcelain=v2', '--branch'], { timeoutMs: 10_000 })
    if (r.exitCode !== 0) return
    let changed = 0
    for (const line of r.stdout.split(/\r?\n/)) {
      if (!line) continue
      if (line.startsWith('# branch.ab ')) {
        const m = /\+(\d+) -(\d+)/.exec(line)
        if (m) {
          t.ahead = Number(m[1])
          t.behind = Number(m[2])
        }
      } else if (!line.startsWith('#')) changed++
    }
    t.changed = changed
  } catch {
    // Leave its status unknown.
  }
}

async function refresh($: EngineInterface) {
  if (refreshing) {
    again = true
    return
  }
  refreshing = true
  try {
    const cwd = await $.session.cwd()
    const top = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd, timeoutMs: 10_000 })
    if (top.exitCode !== 0) {
      view = { kind: 'none', why: 'This session’s folder is not in a git repository.' }
      return
    }
    const here = top.stdout.trim()
    const list = await $.process.run(['git', 'worktree', 'list', '--porcelain'], { cwd, timeoutMs: 10_000 })
    if (list.exitCode !== 0) {
      view = { kind: 'none', why: `git worktree list failed: ${list.stderr.trim().split('\n')[0] ?? ''}` }
      return
    }
    const trees = parseList(list.stdout)
    await Promise.all(trees.slice(0, MAX_STATUS).map(t => readStatus($, t)))
    const main = trees[0]?.path ?? here
    view = { kind: 'trees', repo: base(main), here, trees, at: await $.clock.now() }
  } catch (err) {
    view = { kind: 'none', why: `Could not run git: ${String(err).split('\n')[0]}` }
  } finally {
    refreshing = false
    if (view.kind === 'trees' && !autoOpened) {
      autoOpened = true
      void $.ui.open({ id: PANE, title: TITLE })
    }
    $.ui.invalidate('ui.render')
    if (again) {
      again = false
      void refresh($)
    }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: COMMAND, description: 'Show the git worktrees of this repository in a pane' })
    // Opens the pane by itself where there is something to show.
    await refresh($)
    $.clock.every(60_000, () => refresh($))
    return started
  })

  on('command.run', { command: COMMAND }, async $ => {
    await refresh($)
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: view.kind === 'trees' ? `${view.trees.length} worktree(s) in ${view.repo}.` : view.why }
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    void refresh($)
    return done
  })

  on('tool.call', async ($, e, next) => {
    try {
      return await next(e)
    } finally {
      if (REFRESH_AFTER.has(e.tool)) void refresh($)
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const refreshButton = (
      <Button key="refresh" onPress={() => refresh($)}>
        Refresh
      </Button>
    )
    if (view.kind === 'none') {
      return (
        <Box flexDirection="column" gap={1}>
          <Text dimColor>{view.why}</Text>
          {refreshButton}
        </Box>
      )
    }
    const here = norm(view.here)
    const rows = view.trees.map(t => {
      const isHere = norm(t.path) === here
      const name = t.isBare ? '(bare)' : t.branch ?? `detached ${t.head}`
      const marks: string[] = []
      if (t.changed) marks.push(`±${t.changed}`)
      if (t.ahead) marks.push(`↑${t.ahead}`)
      if (t.behind) marks.push(`↓${t.behind}`)
      if (t.isLocked) marks.push('locked')
      if (t.isPrunable) marks.push('missing')
      return (
        <Box key={t.path} flexDirection="column">
          <Box flexDirection="row" gap={1}>
            <Text color={isHere ? 'success' : undefined}>{isHere ? '●' : '○'}</Text>
            <Text weight={isHere ? 'semibold' : 'regular'} wrap="truncate-middle">
              {name}
            </Text>
            {t.changed === 0 && !t.ahead && !t.behind && !t.isLocked && !t.isPrunable ? (
              <Text dimColor>clean</Text>
            ) : (
              <Text color="warning">{marks.join(' ')}</Text>
            )}
          </Box>
          <Text dimColor mono wrap="truncate-start">
            {'  '}
            {t.path}
          </Text>
        </Box>
      )
    })
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Text weight="semibold">{view.repo}</Text>
          <Text dimColor>
            {view.trees.length} worktree{view.trees.length === 1 ? '' : 's'}
          </Text>
        </Box>
        {rows}
        {refreshButton}
      </Box>
    )
  })
}

// worktree-pane: the commit history of the session's repository as a graph, in
// a pane beside the chat, like `git log --graph`. Each commit: its lane in the
// graph, short hash, branches and tags on it, subject and age. Refreshed when a
// session starts, after each turn, after a command or worktree tool runs, once
// a minute, and on the pane's buttons.

import type { EngineInterface, Register } from 'claude-code'

const PANE = 'git-graph'
const TITLE = 'Git graph'
const COMMAND = 'gitgraph'
// Tools that can commit, switch branches or move a worktree.
const REFRESH_AFTER = new Set(['Bash', 'PowerShell', 'EnterWorktree', 'ExitWorktree'])
// How many commits the graph shows.
const LIMIT = 80
// Lane colors, by graph column.
const LANES = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#7dcfff', '#f7768e']

// Field separators in git's output: a record mark before the commit's fields
// (everything before it on the line is the graph), and a unit mark between them.
const RS = '\x1e'
const US = '\x1f'

type Ref = { name: string; kind: 'head' | 'local' | 'remote' | 'tag' }
type Line =
  | { graph: string } // a graph-only row joining or splitting lanes
  | { graph: string; hash: string; refs: Ref[]; subject: string; age: string }

type View =
  | { kind: 'none'; why: string }
  | { kind: 'graph'; repo: string; branch: string; lines: Line[]; isAll: boolean }

let view: View = { kind: 'none', why: 'Reading…' }
let isAll = true
let refreshing = false
let again = false
// The pane opens by itself once, the first time a refresh finds a repository.
// A pane the person then closes stays closed until they ask for it.
let autoOpened = false

const base = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? p

// A ref is a remote one when it starts with a remote's name; local branch
// names can hold a slash too (claude/xyz).
function parseRefs(d: string, remotes: string[]): Ref[] {
  const refs: Ref[] = []
  for (const part of d.split(', ').map(s => s.trim()).filter(Boolean)) {
    if (part.startsWith('HEAD -> ')) refs.push({ name: part.slice(8), kind: 'head' })
    else if (part === 'HEAD') refs.push({ name: 'HEAD', kind: 'head' })
    else if (part.startsWith('tag: ')) refs.push({ name: part.slice(5), kind: 'tag' })
    else if (remotes.some(r => part.startsWith(`${r}/`))) refs.push({ name: part, kind: 'remote' })
    else refs.push({ name: part, kind: 'local' })
  }
  // origin/HEAD only repeats where the default branch is.
  return refs.filter(r => !r.name.endsWith('/HEAD'))
}

function parseLog(out: string, remotes: string[]): Line[] {
  const lines: Line[] = []
  for (const raw of out.split(/\r?\n/)) {
    if (!raw.trim()) continue
    const at = raw.indexOf(RS)
    if (at < 0) {
      lines.push({ graph: raw.trimEnd() })
      continue
    }
    const [hash = '', d = '', subject = '', age = ''] = raw.slice(at + 1).split(US)
    lines.push({ graph: raw.slice(0, at), hash, refs: parseRefs(d, remotes), subject, age })
  }
  return lines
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
    const head = await $.process.run(['git', 'branch', '--show-current'], { cwd, timeoutMs: 10_000 })
    const remote = await $.process.run(['git', 'remote'], { cwd, timeoutMs: 10_000 })
    const remotes = remote.exitCode === 0 ? remote.stdout.split(/\r?\n/).filter(Boolean) : []
    const args = ['git', '-c', 'core.quotepath=off', 'log', '--graph', '--color=never', `-n${LIMIT}`]
    if (isAll) args.push('--all')
    args.push(`--format=${RS}%h${US}%D${US}%s${US}%cr`)
    const log = await $.process.run(args, { cwd, timeoutMs: 15_000 })
    if (log.exitCode !== 0) {
      const why = log.stderr.trim().split('\n')[0] ?? ''
      view = { kind: 'none', why: /does not have any commits/.test(why) ? 'No commits yet.' : `git log failed: ${why}` }
      return
    }
    view = {
      kind: 'graph',
      repo: base(top.stdout.trim()),
      branch: head.stdout.trim(),
      lines: parseLog(log.stdout, remotes),
      isAll,
    }
  } catch (err) {
    view = { kind: 'none', why: `Could not run git: ${String(err).split('\n')[0]}` }
  } finally {
    refreshing = false
    if (view.kind === 'graph' && !autoOpened) {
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

const REF_COLOR: Record<Ref['kind'], string> = {
  head: '#9ece6a',
  local: '#7dcfff',
  remote: '#f7768e',
  tag: '#e0af68',
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: COMMAND, description: 'Show the commit graph of this repository in a pane' })
    // Opens the pane by itself where there is something to show.
    await refresh($)
    $.clock.every(60_000, () => refresh($))
    return started
  })

  on('command.run', { command: COMMAND }, async $ => {
    await refresh($)
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: view.kind === 'graph' ? `Commit graph of ${view.repo}.` : view.why }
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
    const buttons = (
      <Box key="buttons" flexDirection="row" gap={1}>
        <Button onPress={() => refresh($)}>Refresh</Button>
        <Button
          onPress={() => {
            isAll = !isAll
            return refresh($)
          }}
        >
          {isAll ? 'Current branch only' : 'All branches'}
        </Button>
      </Box>
    )
    if (view.kind === 'none') {
      return (
        <Box flexDirection="column" gap={1}>
          <Text dimColor>{view.why}</Text>
          {buttons}
        </Box>
      )
    }

    // The graph, one colored run per lane: git draws lane n at column 2n
    // (its slants at the odd columns between).
    const graph = (g: string) => {
      const runs: { text: string; lane: number }[] = []
      for (let i = 0; i < g.length; i++) {
        const lane = Math.floor(i / 2)
        const last = runs[runs.length - 1]
        if (last && last.lane === lane) last.text += g[i]
        else runs.push({ text: g[i] ?? '', lane })
      }
      return runs.map((r, i) => (
        <Text key={`g${i}`} color={r.text.trim() ? LANES[r.lane % LANES.length] : undefined}>
          {r.text}
        </Text>
      ))
    }

    const rows = view.lines.map((l, i) => {
      if (!('hash' in l)) {
        return (
          <Text key={`l${i}`} mono wrap="clip">
            {graph(l.graph)}
          </Text>
        )
      }
      return (
        <Text key={`l${i}`} mono wrap="truncate-end">
          {graph(l.graph)}
          <Text dimColor>{l.hash} </Text>
          {l.refs.map(r => (
            <Text key={r.name} color={REF_COLOR[r.kind]} weight={r.kind === 'head' ? 'bold' : 'regular'}>
              {r.kind === 'tag' ? `[${r.name}]` : `(${r.name})`}{' '}
            </Text>
          ))}
          <Text>{l.subject}</Text>
          <Text dimColor> · {l.age}</Text>
        </Text>
      )
    })

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Text weight="semibold">{view.repo}</Text>
          <Text dimColor>
            {view.branch ? `on ${view.branch}` : 'detached HEAD'} · {view.isAll ? 'all branches' : 'this branch'}
          </Text>
        </Box>
        {buttons}
        <Box flexDirection="column">{rows}</Box>
      </Box>
    )
  })
}

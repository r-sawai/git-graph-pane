// git-graph-pane: the commit history of the session's repository as a graph,
// in a pane beside the chat. Each row: the commit's dot on its lane with the
// lines through it, branch and tag pills, subject, author and age. Refreshed
// when a session starts, after each turn, after a command or worktree tool
// runs, once a minute, and on the pane's buttons.

import type { EngineInterface, Register } from 'claude-code'
import { layout, rowSvg, graphWidth, ROW_H, type Row } from './graph'

const PANE = 'git-graph'
const TITLE = 'Git graph'
const COMMAND = 'gitgraph'
// Tools that can commit, switch branches or move a worktree.
const REFRESH_AFTER = new Set(['Bash', 'PowerShell', 'EnterWorktree', 'ExitWorktree'])
// How many commits the graph shows.
const LIMIT = 80
// Lane colors.
const LANES = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#7dcfff', '#f7768e', '#73daca', '#ff9e64']
// A pill's text color; its background is the same with alpha.
const REF_COLOR: Record<Ref['kind'], string> = {
  head: '#9ece6a',
  local: '#7dcfff',
  remote: '#f7768e',
  tag: '#e0af68',
}

const US = '\x1f'

type Ref = { name: string; kind: 'head' | 'local' | 'remote' | 'tag' }
type Entry = { hash: string; parents: string[]; refs: Ref[]; subject: string; author: string; age: string }

type View =
  | { kind: 'none'; why: string }
  | {
      kind: 'graph'
      repo: string
      branch: string
      head: string
      entries: Entry[]
      rows: Row[]
      lanes: number
      isAll: boolean
    }

let view: View = { kind: 'none', why: 'Reading…' }
let isAll = true
let refreshing = false
let again = false
// The pane opens by itself once, the first time a refresh finds a repository.
// A pane the person then closes stays closed until they ask for it.
let autoOpened = false
// The Fetch button: whether a fetch runs, and what the last one came to.
let fetching = false
// The sandbox's time zone is unknown, so the note says how long ago, not a time.
let fetchNote: { at: number } | { error: string } | undefined

// Fetches every remote (pruning branches deleted there), then redraws, so the
// remote branches in the graph are as on the server.
async function fetchAll($: EngineInterface) {
  if (fetching) return
  fetching = true
  fetchNote = undefined
  $.ui.invalidate('ui.render')
  try {
    const cwd = await $.session.cwd()
    const r = await $.process.run(['git', 'fetch', '--all', '--prune', '--quiet'], { cwd, timeoutMs: 120_000 })
    fetchNote =
      r.exitCode === 0
        ? { at: await $.clock.now() }
        : { error: `fetch failed: ${r.stderr.trim().split('\n').pop() ?? ''}` }
  } catch (err) {
    fetchNote = { error: `fetch failed: ${String(err).split('\n')[0]}` }
  } finally {
    fetching = false
    await refresh($)
  }
}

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

function parseLog(out: string, remotes: string[]): Entry[] {
  const entries: Entry[] = []
  for (const raw of out.split(/\r?\n/)) {
    if (!raw.includes(US)) continue
    const [hash = '', parents = '', d = '', subject = '', author = '', age = ''] = raw.split(US)
    entries.push({ hash, parents: parents.split(' ').filter(Boolean), refs: parseRefs(d, remotes), subject, author, age })
  }
  return entries
}

// "3 hours ago" → "3h"
function shortAge(age: string) {
  const m = /^(\d+) (second|minute|hour|day|week|month|year)s? ago$/.exec(age)
  if (!m) return age.replace(/ ago$/, '')
  const unit = { second: 's', minute: 'm', hour: 'h', day: 'd', week: 'w', month: 'mo', year: 'y' }[m[2] ?? ''] ?? ''
  return `${m[1]}${unit}`
}

const sinceFetch = (ms: number) => {
  const m = Math.floor(ms / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`
}

async function refresh($: EngineInterface) {
  if (refreshing) {
    again = true
    return
  }
  refreshing = true
  try {
    const cwd = await $.session.cwd()
    const run = (args: string[]) => $.process.run(['git', '-c', 'core.quotepath=off', ...args], { cwd, timeoutMs: 15_000 })
    const top = await run(['rev-parse', '--show-toplevel'])
    if (top.exitCode !== 0) {
      view = { kind: 'none', why: 'This session’s folder is not in a git repository.' }
      return
    }
    const [branch, head, remote] = await Promise.all([
      run(['branch', '--show-current']),
      run(['rev-parse', 'HEAD']),
      run(['remote']),
    ])
    const remotes = remote.exitCode === 0 ? remote.stdout.split(/\r?\n/).filter(Boolean) : []
    const args = ['log', '--topo-order', `-n${LIMIT}`, `--format=%H${US}%P${US}%D${US}%s${US}%an${US}%cr`]
    if (isAll) args.push('--all')
    const log = await run(args)
    if (log.exitCode !== 0) {
      const why = log.stderr.trim().split('\n')[0] ?? ''
      view = { kind: 'none', why: /does not have any commits/.test(why) ? 'No commits yet.' : `git log failed: ${why}` }
      return
    }
    const entries = parseLog(log.stdout, remotes)
    const { rows, width } = layout(entries)
    view = {
      kind: 'graph',
      repo: base(top.stdout.trim()),
      branch: branch.stdout.trim(),
      head: head.stdout.trim(),
      entries,
      rows,
      lanes: width,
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
        <Button onPress={() => fetchAll($)}>{fetching ? 'Fetching…' : 'Fetch'}</Button>
        <Button onPress={() => refresh($)}>Refresh</Button>
        <Button
          onPress={() => {
            isAll = !isAll
            return refresh($)
          }}
        >
          {isAll ? 'This branch' : 'All branches'}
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

    const { entries, rows, lanes, head } = view
    const now = await $.clock.now()
    const width = graphWidth(lanes)
    // The terminal draws no Svg: there each row's dot is a plain ● or ◉.
    const isDrawn = e.surface === 'desktop' || e.surface === 'mobile'
    const Svg = isDrawn ? $.ui.resolve(e).Svg : undefined
    const list = entries.map((c, i) => {
      const row = rows[i]
      if (!row) return null
      const isHead = c.hash === head
      return (
        <Box
          key={c.hash}
          flexDirection="row"
          alignItems="center"
          gap={1}
          paddingRight={1}
          hover={{ backgroundColor: '#ffffff10' }}
        >
          {Svg ? (
            <Svg source={rowSvg(row, lanes, LANES, isHead)} alt="" width={width} height={ROW_H} />
          ) : (
            <Text color={LANES[row.lane % LANES.length]}>{isHead ? '◉' : '●'}</Text>
          )}
          <Box flexDirection="row" alignItems="center" gap={1} flexGrow={1} flexShrink={1} minWidth={0}>
            {c.refs.map(r => (
              <Box key={r.name} flexShrink={0} paddingX={1} backgroundColor={`${REF_COLOR[r.kind]}26`}>
                <Text size="footnote" weight="medium" color={REF_COLOR[r.kind]} wrap="truncate-end">
                  {r.kind === 'tag' ? `🏷 ${r.name}` : r.name}
                </Text>
              </Box>
            ))}
            <Text wrap="truncate-end" weight={isHead ? 'semibold' : 'regular'}>
              {c.subject}
            </Text>
          </Box>
          <Box flexShrink={0} flexDirection="row" gap={1}>
            <Text size="footnote" dimColor wrap="truncate-end">
              {c.author}
            </Text>
            <Text size="footnote" dimColor mono tabular>
              {shortAge(c.age)}
            </Text>
            <Text size="footnote" dimColor mono>
              {c.hash.slice(0, 7)}
            </Text>
          </Box>
        </Box>
      )
    })

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap={1}>
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Text weight="semibold">{view.repo}</Text>
            <Text size="footnote" dimColor>
              {view.branch ? `on ${view.branch}` : 'detached HEAD'} · {view.isAll ? 'all branches' : 'this branch'}
            </Text>
            {fetchNote && 'error' in fetchNote ? (
              <Text size="footnote" color="error" wrap="truncate-end">
                · {fetchNote.error}
              </Text>
            ) : fetchNote ? (
              <Text size="footnote" dimColor>
                · fetched {sinceFetch(now - fetchNote.at)}
              </Text>
            ) : null}
          </Box>
          {buttons}
        </Box>
        <Box flexDirection="column">{list}</Box>
      </Box>
    )
  })
}

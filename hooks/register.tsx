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
    $.ui.invalidate('ui.render')
    await refresh($)
  }
}

const base = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? p

// Use Git's namespaces so origin/topic can also be a local branch.
function parseRefs(d: string): Ref[] {
  const refs: Ref[] = []
  for (const part of d.split(', ')) {
    if (!part) continue
    if (part.startsWith('HEAD -> refs/heads/')) refs.push({ name: part.slice('HEAD -> refs/heads/'.length), kind: 'head' })
    else if (part === 'HEAD') refs.push({ name: 'HEAD', kind: 'head' })
    else if (part.startsWith('tag: refs/tags/')) refs.push({ name: part.slice('tag: refs/tags/'.length), kind: 'tag' })
    else if (part.startsWith('refs/remotes/')) {
      if (!part.endsWith('/HEAD')) refs.push({ name: part.slice('refs/remotes/'.length), kind: 'remote' })
    } else refs.push({ name: part.replace(/^refs\/(heads\/)?/, ''), kind: 'local' })
  }
  return refs
}

function refPriority(ref: Ref) {
  if (ref.kind === 'head') return 0
  const name = ref.kind === 'remote' ? ref.name.replace(/^[^/]+\//, '') : ref.name
  if (ref.kind !== 'tag' && /^(main|master|dev|develop)$/.test(name)) return 1
  return ref.kind === 'local' ? 2 : ref.kind === 'tag' ? 3 : 4
}

const REF_PATH = {
  head: 'M3 8l3 3 7-7',
  local: 'M4 5v6M4 10c0-4 8 0 8-5M2 3a2 2 0 1 0 4 0a2 2 0 1 0-4 0M10 3a2 2 0 1 0 4 0a2 2 0 1 0-4 0M2 13a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  remote: 'M5 13a3.5 3.5 0 0 1-.6-7 4.5 4.5 0 0 1 8.7 1.3A3 3 0 0 1 12 13Z',
  tag: 'M2 2h6l6 6-6 6-6-6ZM5 5h.2',
}

// Paths and titles are fixed strings, never repository data.
function iconSvg(path: string, color: string, size: number, title = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16">` +
    (title ? `<title>${title}</title>` : '') +
    `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}

function refSvg(kind: Ref['kind']) {
  return iconSvg(REF_PATH[kind], REF_COLOR[kind], 14)
}

const ACTIONS = {
  fetch: { label: 'Fetch', glyph: '⇩', path: 'M8 2v8m-4-4 4 4 4-4M2 10v3h12v-3' },
  fetching: { label: 'Fetching…', glyph: '…', path: 'M3 8h.3M8 8h.3M13 8h.3' },
  refresh: { label: 'Refresh', glyph: '↻', path: 'M14 2v5h-5M14 7a6 6 0 1 0-1.2 4.7' },
  all: { label: 'Show this branch', glyph: '⑂', path: REF_PATH.local },
  current: { label: 'Show all branches', glyph: '│', path: 'M8 5v6M6 3a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 13a2 2 0 1 0 4 0a2 2 0 1 0-4 0' },
}

function parseLog(out: string): Entry[] {
  const entries: Entry[] = []
  for (const raw of out.split(/\r?\n/)) {
    if (!raw.includes(US)) continue
    const [hash = '', parents = '', d = '', subject = '', author = '', age = ''] = raw.split(US)
    entries.push({ hash, parents: parents.split(' ').filter(Boolean), refs: parseRefs(d), subject, author, age })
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
    const [branch, head] = await Promise.all([
      run(['branch', '--show-current']),
      run(['rev-parse', 'HEAD']),
    ])
    const all = isAll
    const args = ['log', '--decorate=full', '--topo-order', `-n${LIMIT}`, `--format=%H${US}%P${US}%D${US}%s${US}%an${US}%cr`]
    if (all) args.push('--all')
    const log = await run(args)
    if (log.exitCode !== 0) {
      const why = log.stderr.trim().split('\n')[0] ?? ''
      view = { kind: 'none', why: /does not have any commits/.test(why) ? 'No commits yet.' : `git log failed: ${why}` }
      return
    }
    const entries = parseLog(log.stdout)
    const { rows, width } = layout(entries)
    view = {
      kind: 'graph',
      repo: base(top.stdout.trim()),
      branch: branch.stdout.trim(),
      head: head.stdout.trim(),
      entries,
      rows,
      lanes: width,
      isAll: all,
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
    const isDrawn = e.surface === 'desktop' || e.surface === 'mobile'
    const Svg = isDrawn ? $.ui.resolve(e).Svg : undefined
    const actionIcon = (action: keyof typeof ACTIONS) => {
      const { label, glyph, path } = ACTIONS[action]
      if (!Svg) return glyph
      const color = action === 'current' ? REF_COLOR.head : action === 'fetching' ? REF_COLOR.tag : '#8295b5'
      return <Svg source={iconSvg(path, color, 18, label)} alt={label} width={18} height={18} />
    }
    const buttons = (
      <Box key="buttons" flexDirection="row" gap={1}>
        <Button onPress={() => fetchAll($)}>{actionIcon(fetching ? 'fetching' : 'fetch')}</Button>
        <Button onPress={() => refresh($)}>{actionIcon('refresh')}</Button>
        <Button
          onPress={() => {
            isAll = !isAll
            return refresh($)
          }}
        >
          {actionIcon(isAll ? 'all' : 'current')}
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
    // Terminal rows only have a single dot regardless of graph width.
    const compact = isDrawn && lanes > 12
    const dense = isDrawn && lanes > 20
    const refLimit = compact ? 1 : 2
    const list = entries.map((c, i) => {
      const row = rows[i]
      if (!row) return null
      const isHead = c.hash === head
      const refs = c.refs.length <= refLimit ? c.refs : [...c.refs]
        .sort((a, b) => refPriority(a) - refPriority(b))
        .slice(0, refLimit)
      const hidden = c.refs.length - refs.length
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
            {refs.map(r => (
              <Box key={`${r.kind}:${r.name}`} flexDirection="row" alignItems="center" gap={1} flexShrink={1} minWidth={0} paddingX={1} backgroundColor={`${REF_COLOR[r.kind]}26`}>
                {Svg ? <Svg source={refSvg(r.kind)} alt={r.kind} width={14} height={14} /> : null}
                <Text size="footnote" weight="medium" color={REF_COLOR[r.kind]} wrap="truncate-end">
                  {Svg ? r.name : `${{ head: '✓', local: '⑂', remote: '☁', tag: '#' }[r.kind]} ${r.name}`}
                </Text>
              </Box>
            ))}
            {hidden > 0 ? <Text size="footnote" dimColor>{`+${hidden}`}</Text> : null}
            <Text wrap="truncate-end" weight={isHead ? 'semibold' : 'regular'}>
              {c.subject}
            </Text>
          </Box>
          <Box flexShrink={1} minWidth={0} flexDirection="row" gap={1}>
            {compact ? null : (
              <Text size="footnote" dimColor wrap="truncate-end">
                {c.author}
              </Text>
            )}
            <Text size="footnote" dimColor mono tabular>
              {shortAge(c.age)}
            </Text>
            {dense ? null : (
              <Text size="footnote" dimColor mono>
                {c.hash.slice(0, 7)}
              </Text>
            )}
          </Box>
        </Box>
      )
    })

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection={e.surface === "mobile" ? "column" : "row"} justifyContent="space-between" gap={1}>
          <Box flexDirection="row" alignItems="center" gap={1} flexShrink={1} minWidth={0}>
            <Text weight="semibold" wrap="truncate-end">{view.repo}</Text>
            <Text size="footnote" dimColor wrap="truncate-end">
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
        {entries.length ? <Box flexDirection="column">{list}</Box> : <Text dimColor>No commits yet.</Text>}
      </Box>
    )
  })
}

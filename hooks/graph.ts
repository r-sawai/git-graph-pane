// Lays out a commit graph in lanes and draws one row of it as SVG: a dot for
// the commit, and curves for the lines passing through, merging in and
// branching off. Pure functions: no engine calls.

export type Commit = { hash: string; parents: string[]; refs?: { name: string; kind: string }[] }
// An edge within a row's half, from lane `from` to lane `to`.
export type Edge = { from: number; to: number; lane: number }
export type Row = { lane: number; top: Edge[]; bottom: Edge[] }

const TRUNKS = ['main', 'master', 'dev', 'develop']

export function preferredBranch(ref: { name: string; kind: string }) {
  if (ref.kind === 'tag') return undefined
  const name = ref.kind === 'remote' ? ref.name.replace(/^[^/]+\//, '') : ref.name
  return TRUNKS.includes(name) || name.startsWith('dev/') ? name : undefined
}

// Reserve only visible first-parent chains. A shared ancestor belongs to
// the higher-priority branch. Local names win over remote counterparts.
function preferredLanes(commits: Commit[]) {
  const byHash = new Map(commits.map(c => [c.hash, c]))
  const tips = new Map<string, Commit>()
  for (const c of commits) {
    for (const ref of c.refs ?? []) {
      const name = preferredBranch(ref)
      if (name && (ref.kind !== 'remote' || !tips.has(name))) tips.set(name, c)
    }
  }
  const preferred = new Map<string, number>()
  let count = 0
  const devBranches = [...tips.keys()].filter(name => name.startsWith('dev/')).sort()
  for (const name of [...TRUNKS, ...devBranches]) {
    let c = tips.get(name)
    if (!c || preferred.has(c.hash)) continue
    while (c && !preferred.has(c.hash)) {
      preferred.set(c.hash, count)
      c = byHash.get(c.parents[0] ?? '')
    }
    count++
  }
  return { preferred, count }
}

// Commits must come children first (`git log --topo-order`).
export function layout(commits: Commit[]): { rows: Row[]; width: number } {
  const { preferred, count } = preferredLanes(commits)
  const lanes: (string | null)[] = Array(count).fill(null)
  const rows: Row[] = []
  const freeLane = () => {
    const slot = lanes.indexOf(null, count)
    return slot < 0 ? lanes.push(null) - 1 : slot
  }
  let width = 1
  for (const c of commits) {
    const active = lanes.indexOf(c.hash)
    const col = preferred.get(c.hash) ?? (active >= 0 ? active : freeLane())
    const top: Edge[] = []
    lanes.forEach((h, j) => {
      if (h === null) return
      if (h === c.hash) top.push({ from: j, to: col, lane: j }) // merges in here
      else top.push({ from: j, to: j, lane: j }) // passes by
    })
    // Every lane that waited for this commit ends here.
    for (let j = 0; j < lanes.length; j++) if (lanes[j] === c.hash) lanes[j] = null

    const bottom: Edge[] = []
    const opened = new Set<number>()
    c.parents.forEach((parent, i) => {
      // A side branch can reach an older ancestor before the trunk tip
      // appears. Keep both lines until they meet at the ancestor's dot.
      let k = lanes.indexOf(parent)
      if (i === 0 && col < count) k = -1
      if (k < 0) {
        k = i === 0 ? col : freeLane()
        lanes[k] = parent
        opened.add(k)
      }
      bottom.push({ from: col, to: k, lane: k })
    })
    lanes.forEach((h, j) => {
      if (h === null || opened.has(j)) return
      bottom.push({ from: j, to: j, lane: j }) // the commit's own lane, or one passing by
    })
    while (lanes.length > count && lanes[lanes.length - 1] === null) lanes.pop()
    width = Math.max(width, col + 1, ...top.map(e => e.from + 1), ...bottom.map(e => e.to + 1))
    rows.push({ lane: col, top, bottom })
  }
  return { rows, width }
}

// Use the same spacing across the entire pane so consecutive rows align.
const spacing = (lanes: number) => lanes <= 6 ? 14 : lanes <= 12 ? 10 : lanes <= 20 ? 8 : 6
export const ROW_H = 26
const INSET = 7

export const graphWidth = (lanes: number) => INSET * 2 + spacing(lanes) * (lanes - 1)

const x = (lane: number, step: number) => INSET + lane * step

function path(e: Edge, step: number, y0: number, y1: number) {
  const x0 = x(e.from, step)
  const x1 = x(e.to, step)
  if (x0 === x1) return `M${x0} ${y0}V${y1}`
  const ym = (y0 + y1) / 2
  return `M${x0} ${y0}C${x0} ${ym} ${x1} ${ym} ${x1} ${y1}`
}

export function rowSvg(row: Row, lanes: number, colors: string[], isHead: boolean) {
  const w = graphWidth(lanes)
  const step = spacing(lanes)
  const radius = Math.min(4, step / 3)
  const ring = Math.min(5.5, step / 2)
  const stroke = step <= 8 ? 1.5 : 2
  const mid = ROW_H / 2
  const color = (lane: number) => colors[lane % colors.length]
  const lines = [
    ...row.top.map(e => `<path d="${path(e, step, 0, mid)}" stroke="${color(e.lane)}"/>`),
    ...row.bottom.map(e => `<path d="${path(e, step, mid, ROW_H)}" stroke="${color(e.lane)}"/>`),
  ]
  const c = color(row.lane)
  const dot = isHead
    ? `<circle cx="${x(row.lane, step)}" cy="${mid}" r="${ring}" fill="#1e1b2e" stroke="${c}" stroke-width="${step <= 8 ? 1.5 : 2.5}"/>`
    : `<circle cx="${x(row.lane, step)}" cy="${mid}" r="${radius}" fill="${c}"/>`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ROW_H}" viewBox="0 0 ${w} ${ROW_H}">` +
    `<g fill="none" stroke-width="${stroke}" stroke-linecap="round">${lines.join('')}</g>${dot}</svg>`
  )
}

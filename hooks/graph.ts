// Lays out a commit graph in lanes and draws one row of it as SVG: a dot for
// the commit, and curves for the lines passing through, merging in and
// branching off. Pure functions: no engine calls.

export type Commit = { hash: string; parents: string[] }
// An edge within a row's half, from lane `from` to lane `to`.
export type Edge = { from: number; to: number; lane: number }
export type Row = { lane: number; top: Edge[]; bottom: Edge[] }

// Commits must come children first (`git log --topo-order`).
export function layout(commits: Commit[]): { rows: Row[]; width: number } {
  const lanes: (string | null)[] = []
  const rows: Row[] = []
  let width = 1
  for (const c of commits) {
    let col = lanes.indexOf(c.hash)
    const isTip = col < 0
    if (isTip) {
      col = lanes.indexOf(null)
      if (col < 0) col = lanes.push(null) - 1
    }
    const top: Edge[] = []
    lanes.forEach((h, j) => {
      if (h === null) return
      if (h === c.hash) top.push({ from: j, to: col, lane: j }) // merges in here
      else top.push({ from: j, to: j, lane: j }) // passes by
    })
    // Every lane that waited for this commit ends here.
    for (let j = 0; j < lanes.length; j++) if (lanes[j] === c.hash) lanes[j] = null

    const bottom: Edge[] = []
    const [first, ...rest] = c.parents
    if (first !== undefined) {
      const k = lanes.indexOf(first)
      if (k >= 0 && k !== col) bottom.push({ from: col, to: k, lane: k }) // joins a lane already there
      else lanes[col] = first
    }
    // Lanes a merge's other parents open in this row start at the dot.
    const opened = new Set<number>()
    for (const p of rest) {
      let k = lanes.indexOf(p)
      if (k < 0) {
        k = lanes.indexOf(null)
        if (k < 0 || k === col) k = lanes.indexOf(null, col + 1)
        if (k < 0) k = lanes.push(null) - 1
        lanes[k] = p
        opened.add(k)
      }
      bottom.push({ from: col, to: k, lane: k })
    }
    lanes.forEach((h, j) => {
      if (h === null || opened.has(j)) return
      bottom.push({ from: j, to: j, lane: j }) // the commit's own lane, or one passing by
    })
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop()
    width = Math.max(width, col + 1, ...top.map(e => e.from + 1), ...bottom.map(e => e.to + 1))
    rows.push({ lane: col, top, bottom })
  }
  return { rows, width }
}

export const LANE_W = 14
export const ROW_H = 26
const PAD = 6
const R = 4

export const graphWidth = (lanes: number) => PAD * 2 + LANE_W * (lanes - 1) + 2

const x = (lane: number) => PAD + 1 + lane * LANE_W

function path(e: Edge, y0: number, y1: number) {
  const x0 = x(e.from)
  const x1 = x(e.to)
  if (x0 === x1) return `M${x0} ${y0}V${y1}`
  const ym = (y0 + y1) / 2
  return `M${x0} ${y0}C${x0} ${ym} ${x1} ${ym} ${x1} ${y1}`
}

export function rowSvg(row: Row, lanes: number, colors: string[], isHead: boolean) {
  const w = graphWidth(lanes)
  const mid = ROW_H / 2
  const color = (lane: number) => colors[lane % colors.length]
  const lines = [
    ...row.top.map(e => `<path d="${path(e, 0, mid)}" stroke="${color(e.lane)}"/>`),
    ...row.bottom.map(e => `<path d="${path(e, mid, ROW_H)}" stroke="${color(e.lane)}"/>`),
  ]
  const c = color(row.lane)
  const dot = isHead
    ? `<circle cx="${x(row.lane)}" cy="${mid}" r="${R + 1.5}" fill="#1e1b2e" stroke="${c}" stroke-width="2.5"/>`
    : `<circle cx="${x(row.lane)}" cy="${mid}" r="${R}" fill="${c}"/>`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ROW_H}" viewBox="0 0 ${w} ${ROW_H}">` +
    `<g fill="none" stroke-width="2" stroke-linecap="round">${lines.join('')}</g>${dot}</svg>`
  )
}

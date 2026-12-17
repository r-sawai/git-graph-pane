// How long ago something happened, short and in Japanese. Computed from
// timestamps rather than taken from `git log %cr`, whose wording follows the
// git locale. Pure functions: no engine calls.

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

// A commit's age for its row: "3分", "2時間", "5日", "3週", "2か月", "1年".
export function shortAge(ms: number) {
  if (ms < MIN) return '今'
  if (ms < HOUR) return `${Math.floor(ms / MIN)}分`
  if (ms < DAY) return `${Math.floor(ms / HOUR)}時間`
  const days = Math.floor(ms / DAY)
  if (days < 14) return `${days}日`
  if (days < 60) return `${Math.floor(days / 7)}週`
  if (days < 365) return `${Math.floor(days / 30)}か月`
  return `${Math.floor(days / 365)}年`
}

// How long ago the last fetch ran: "たった今", "3分前", "2時間前".
export function sinceFetch(ms: number) {
  const m = Math.floor(ms / MIN)
  return m < 1 ? 'たった今' : m < 60 ? `${m}分前` : `${Math.floor(m / 60)}時間前`
}

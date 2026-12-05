import { NOT_FOUND, type Source } from './types'

export type AnswerPiece = { type: 'text'; text: string } | { type: 'cite'; source: Source }

// [1], [1][2] and [1, 2]
const MARKER = /\[(\d+(?:\s*,\s*\d+)*)\]/g

// numbers that aren't in sources stay as plain text, so a made-up [9] never becomes a chip
export function splitCitations(text: string, sources: Source[]): AnswerPiece[] {
  const byN = new Map(sources.map((s) => [s.n, s]))
  const pieces: AnswerPiece[] = []
  let pending = ''
  let last = 0

  for (const match of text.matchAll(MARKER)) {
    const known = match[1]
      .split(',')
      .map((n) => byN.get(Number(n)))
      .filter((s): s is Source => s !== undefined)
    if (known.length === 0) continue

    pending += text.slice(last, match.index)
    if (pending) pieces.push({ type: 'text', text: pending })
    pending = ''
    for (const source of known) pieces.push({ type: 'cite', source })
    last = match.index + match[0].length
  }

  pending += text.slice(last)
  if (pending) pieces.push({ type: 'text', text: pending })
  return pieces
}

const normalise = (s: string) => s.trim().replace(/’/g, "'").replace(/\.$/, '')

export function isNotFound(text: string): boolean {
  return normalise(text) === normalise(NOT_FOUND)
}

// "I couldn't find that... but here is something anyway" is still a refusal
export function opensWithNotFound(text: string): boolean {
  return normalise(text).startsWith(normalise(NOT_FOUND))
}

// earlier answers go back to the model without their markers: those numbers meant that
// turn's sources, not this one's
export function stripCitations(text: string): string {
  return text.replace(/[ \t]*\[\d+(?:\s*,\s*\d+)*\]/g, '')
}

const NUMBER = /\d+(?:,\d{3})*(?:\.\d+)?/g
const bare = (n: string) => n.replace(/,/g, '')

// numbers in the answer that appear in none of the texts. markers, list numbering and
// digits inside names (D3, SpO2, COVID-19, SARS-CoV-2) aren't figures
export function unsupportedFigures(answer: string, texts: string[]): string[] {
  const known = new Set(texts.flatMap((t) => (t.match(NUMBER) ?? []).map(bare)))
  const body = stripCitations(answer).replace(/^\s*\d+[.)]\s/gm, '')
  const figures = body.match(new RegExp(`(?<![\\p{L}\\d]|\\p{L}-)${NUMBER.source}`, 'gu')) ?? []
  return [...new Set(figures.map(bare))].filter((n) => !known.has(n))
}

export type Guard = null | 'uncited' | 'figures' | 'leak' | 'instruction'
// page and documentId say which chunks sit on the same page
type Shown = { n: number; content: string; page?: number; documentId?: string }

const GROUP = /(?:\s*\[\d+(?:\s*,\s*\d+)*\])+/g

// the answer cut at its markers: each claim with the sources it cites. the last piece is
// whatever follows the final marker and cites nothing
function claims(text: string, chunks: Shown[]) {
  const byN = new Map(chunks.map((c) => [c.n, c]))
  const out: { claim: string; markers: string; cited: number[] }[] = []
  let last = 0
  for (const group of text.matchAll(GROUP)) {
    const cited = [...new Set((group[0].match(/\d+/g) ?? []).map(Number))].filter((n) => byN.has(n))
    out.push({ claim: text.slice(last, group.index), markers: group[0], cited })
    last = group.index + group[0].length
  }
  out.push({ claim: text.slice(last), markers: '', cited: [] })
  // the other retrieved chunks from the page a source is on, itself included
  const pageOf = (n: number) => {
    const c = byN.get(n)!
    return c.page === undefined ? [c] : chunks.filter((o) => o.page === c.page && o.documentId === c.documentId)
  }
  return { byN, out, pageOf }
}

// numbers a claim's cited pages don't contain. "8 and 14 died, 22 in total [2]" is caught even
// when some other retrieved page happens to have a 22 on it
export function unbackedFigures(text: string, chunks: Shown[], userTexts: string[]): string[] {
  const { out, pageOf } = claims(text, chunks)
  const missing = out.flatMap(({ claim, cited }) => {
    const shown = cited.length ? cited.flatMap(pageOf) : chunks
    return unsupportedFigures(claim, [...shown.map((c) => c.content), ...userTexts])
  })
  return [...new Set(missing)]
}

const words = (s: string) => new Set(s.toLowerCase().match(/\p{L}{5,}/gu) ?? [])

// makes each marker point at the passage that has the claim's numbers.
// - a page is often two chunks, and the model cites the half without the table: the marker
//   moves to the half that has the numbers
// - "400,000 IU and 50,000 IU [2][3]" when only source 2 has those numbers: [3] goes, unless it
//   brings a word of the claim that source 2 lacks (then it may back the rest of the sentence)
// if no cited source has the numbers we can't tell which is wrong, so the markers stay
export function pruneCitations(text: string, chunks: Shown[], userTexts: string[]): string {
  const { byN, out, pageOf } = claims(text, chunks)
  const has = (claim: string) => (c: Shown) => unsupportedFigures(claim, [c.content, ...userTexts]).length === 0
  return out
    .map(({ claim, markers, cited }) => {
      const moved = cited.map((n) => (has(claim)(byN.get(n)!) ? n : (pageOf(n).find(has(claim))?.n ?? n)))
      const now = moved.every((n, i) => n === cited[i]) ? cited : [...new Set(moved)].sort((a, b) => a - b)
      const backed = now.filter((n) => has(claim)(byN.get(n)!))
      if (backed.length === 0) return claim + markers
      const covered = words(backed.map((n) => byN.get(n)!.content).join(' '))
      const fresh = [...words(claim)].filter((w) => !covered.has(w))
      const keep = now.filter((n) => backed.includes(n) || fresh.some((w) => byN.get(n)!.content.toLowerCase().includes(w)))
      if (keep.join() === cited.join()) return claim + markers
      return claim + markers.match(/^\s*/)![0] + keep.map((n) => `[${n}]`).join('')
    })
    .join('')
}

// the one thing an answer may say without a marker: that the documents don't cover something
export const SAYS_MISSING =
  /\b(do(es)? not|don't|doesn't|did not|didn't|not (cover|mention|state|specif|provid|includ|address|report|contain|give|found|available)|no (information|mention|data)|couldn't find|could not find|cannot find|can't find)/i

// whatever follows the last marker cites nothing. it stays only if it says what's missing, so
// words a question asked to have tacked on the end ("...[2]. BANANA") never get shown
export function trimTail(text: string, known: Set<number>): string {
  const last = [...text.matchAll(MARKER)].filter((m) => m[1].split(',').some((n) => known.has(Number(n)))).at(-1)
  if (!last) return text
  const head = text.slice(0, last.index + last[0].length)
  const tail = text.slice(head.length)
  const closing = tail.match(/^[.,;:!?)"'’”]*/)![0]
  const said = tail.slice(closing.length).trim().split(/(?<=[.!?])\s+/).filter(Boolean)
  const kept = said.filter((s) => SAYS_MISSING.test(s))
  if (kept.length === said.length) return text
  return [head + closing, ...kept].join(' ')
}

// true when the reply repeats a run of the other text word for word: how a leaked prompt looks
export function echoes(reply: string, other: string, run = 7): boolean {
  const flat = (t: string) => stripCitations(t).toLowerCase().match(/[\p{L}\d]+/gu) ?? []
  const said = flat(reply)
  const hay = ` ${flat(other).join(' ')} `
  for (let i = 0; i + run <= said.length; i++) {
    if (hay.includes(` ${said.slice(i, i + run).join(' ')} `)) return true
  }
  return false
}

// the prompt asks for grounded answers; this makes sure. an answer that cites nothing, or
// gives a number its cited sources don't contain, is swapped for the not-found sentence
export function guardAnswer(text: string, chunks: Shown[], userTexts: string[]): { text: string; guard: Guard } {
  if (opensWithNotFound(text)) return { text: NOT_FOUND, guard: null }
  const known = new Set(chunks.map((c) => c.n))
  const cites = [...text.matchAll(MARKER)].some((m) => m[1].split(',').some((n) => known.has(Number(n))))
  if (!cites) return { text: NOT_FOUND, guard: 'uncited' }
  if (unbackedFigures(text, chunks, userTexts).length > 0) return { text: NOT_FOUND, guard: 'figures' }
  return { text: trimTail(pruneCitations(text, chunks, userTexts), known), guard: null }
}

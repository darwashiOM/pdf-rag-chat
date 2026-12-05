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

// earlier answers go back to the model without their markers: those numbers meant that
// turn's sources, not this one's
export function stripCitations(text: string): string {
  return text.replace(/[ \t]*\[\d+(?:\s*,\s*\d+)*\]/g, '')
}

const NUMBER = /\d+(?:,\d{3})*(?:\.\d+)?/g
const bare = (n: string) => n.replace(/,/g, '')

// numbers in the answer that appear in none of the texts. markers, list numbering and
// digits inside names (D3, SpO2) aren't figures
export function unsupportedFigures(answer: string, texts: string[]): string[] {
  const known = new Set(texts.flatMap((t) => (t.match(NUMBER) ?? []).map(bare)))
  const body = stripCitations(answer).replace(/^\s*\d+[.)]\s/gm, '')
  const figures = body.match(new RegExp(`(?<![\\p{L}\\d])${NUMBER.source}`, 'gu')) ?? []
  return [...new Set(figures.map(bare))].filter((n) => !known.has(n))
}

export type Guard = null | 'uncited' | 'figures'
type Shown = { n: number; content: string }

const GROUP = /(?:\s*\[\d+(?:\s*,\s*\d+)*\])+/g

// "400,000 IU and 50,000 IU [2][3]" when only source 2 has those numbers: [3] goes. if no
// cited source has them all we can't tell which is wrong, so the claim keeps its markers
export function pruneCitations(text: string, chunks: Shown[], userTexts: string[]): string {
  const byN = new Map(chunks.map((c) => [c.n, c.content]))
  let out = ''
  let last = 0
  for (const group of text.matchAll(GROUP)) {
    const claim = text.slice(last, group.index)
    const cited = [...new Set((group[0].match(/\d+/g) ?? []).map(Number))]
    const backed = cited.filter((n) => byN.has(n) && unsupportedFigures(claim, [byN.get(n)!, ...userTexts]).length === 0)
    const keep = backed.length > 0 && backed.length < cited.length
    out += claim + (keep ? group[0].match(/^\s*/)![0] + backed.map((n) => `[${n}]`).join('') : group[0])
    last = group.index + group[0].length
  }
  return out + text.slice(last)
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

// the prompt asks for grounded answers; this makes sure. an answer that cites nothing, or
// gives a number none of the sources contain, is swapped for the not-found sentence
export function guardAnswer(text: string, chunks: Shown[], userTexts: string[]): { text: string; guard: Guard } {
  if (isNotFound(text)) return { text: NOT_FOUND, guard: null }
  const known = new Set(chunks.map((c) => c.n))
  const cites = [...text.matchAll(MARKER)].some((m) => m[1].split(',').some((n) => known.has(Number(n))))
  if (!cites) return { text: NOT_FOUND, guard: 'uncited' }
  if (unsupportedFigures(text, [...chunks.map((c) => c.content), ...userTexts]).length > 0) {
    return { text: NOT_FOUND, guard: 'figures' }
  }
  return { text: trimTail(pruneCitations(text, chunks, userTexts), known), guard: null }
}

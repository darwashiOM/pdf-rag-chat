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

// the prompt asks for grounded answers; this makes sure. an answer that cites nothing, or
// gives a number none of the texts contain, is swapped for the not-found sentence
export function guardAnswer(text: string, sources: Source[], texts: string[]): { text: string; guard: Guard } {
  if (isNotFound(text)) return { text: NOT_FOUND, guard: null }
  if (!splitCitations(text, sources).some((p) => p.type === 'cite')) return { text: NOT_FOUND, guard: 'uncited' }
  if (unsupportedFigures(text, texts).length > 0) return { text: NOT_FOUND, guard: 'figures' }
  return { text, guard: null }
}

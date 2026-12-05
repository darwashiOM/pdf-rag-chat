import { rectsFor, splitSentences } from '@/lib/highlight'
import type { Chunk, PageText, Sentence, Span } from '@/lib/types'

const TARGET = 2000
const OVERLAP = 300

// at = where the text starts in its page's markdown
type Part = { text: string; at: number }
// sep is what joins a piece to the one before it
type Piece = Part & { sep: string; heading: string | null }

// String.split, but each part remembers where it was
function splitAt({ text, at }: Part, sep: RegExp): Part[] {
  const out: Part[] = []
  let from = 0
  for (const m of text.matchAll(sep)) {
    out.push({ text: text.slice(from, m.index), at: at + from })
    from = m.index + m[0].length
  }
  out.push({ text: text.slice(from), at: at + from })
  return out
}

function trimPart({ text, at }: Part): Part {
  const trimmed = text.trim()
  return { text: trimmed, at: at + text.indexOf(trimmed) }
}

// break text that has no sentence ends, on spaces where it can
function hardSplit({ text, at }: Part): Part[] {
  const out: Part[] = []
  let from = 0
  while (text.length - from > TARGET) {
    const space = text.lastIndexOf(' ', from + TARGET)
    const cut = space > from ? space : from + TARGET
    out.push({ text: text.slice(from, cut), at: at + from })
    from = cut
    while (/\s/.test(text[from] ?? '')) from++
  }
  if (from < text.length) out.push({ text: text.slice(from), at: at + from })
  return out
}

// whole block if it fits, else lines, then sentences
function splitBlock(block: Part): (Part & { sep: string })[] {
  if (block.text.length <= TARGET) return [{ ...block, sep: '\n\n' }]
  const out: (Part & { sep: string })[] = []
  for (const line of splitAt(block, /\n/g)) {
    let sep = '\n'
    for (const sentence of splitAt(line, /(?<=[.!?])\s+/g)) {
      for (const part of hardSplit(trimPart(sentence))) {
        out.push({ ...part, sep })
        sep = ' '
      }
    }
  }
  if (out.length) out[0].sep = '\n\n'
  return out
}

// where the overlap starts: the tail of the chunk, from a sentence or word where possible
function overlapStart(content: string): number {
  if (content.length <= OVERLAP) return 0
  const base = content.length - OVERLAP
  const tail = content.slice(base)
  const sentence = tail.search(/(?<=[.!?])\s+\S/)
  let start = sentence >= 0 ? sentence : tail.search(/\s/)
  if (start < 0) return base
  while (/\s/.test(tail[start] ?? '')) start++
  return base + start
}

// every sentence of a chunk with its boxes. at = page offset of each character, -1 for glue we added
function sentencesOf(content: string, at: number[], spans: Span[]): Sentence[] {
  return splitSentences(content).map(([start, end]) => {
    const ranges: [number, number][] = []
    for (let i = start; i < end; i++) {
      if (at[i] < 0) continue
      const last = ranges.at(-1)
      if (last && last[1] === at[i]) last[1]++
      else ranges.push([at[i], at[i] + 1])
    }
    return { text: content.slice(start, end), rects: rectsFor(spans, ranges) }
  })
}

const offsets = ({ text, at }: Part) => Array.from(text, (_, i) => at + i)

export function chunkPages(pages: PageText[]): Chunk[] {
  const chunks: Chunk[] = []
  let heading: string | null = null

  for (const { page, markdown, spans = [] } of pages) {
    const pieces: Piece[] = []
    for (const raw of splitAt({ text: markdown, at: 0 }, /\n\s*\n/g)) {
      const block = trimPart(raw)
      if (!block.text) continue
      const match = /^#{1,6}\s+(.+)$/.exec(block.text)
      if (match) heading = match[1].trim()
      for (const piece of splitBlock(block)) pieces.push({ ...piece, heading })
    }

    // overlap comes from the same page only, so a chunk never spans two
    let content = ''
    // page offset of every character of content
    let at: number[] = []
    let fresh = 0
    let chunkHeading: string | null = null
    // column names of the table we're inside, if any
    let tableHead: Part | null = null
    const flush = () => {
      chunks.push({
        page,
        chunkIndex: chunks.length,
        heading: chunkHeading,
        content,
        sentences: sentencesOf(content, at, spans),
      })
      const keep = overlapStart(content)
      content = content.slice(keep)
      at = at.slice(keep)
      fresh = 0
    }
    for (const piece of pieces) {
      if (fresh > 0 && fresh + piece.sep.length + piece.text.length > TARGET) flush()
      const row = piece.text.includes(' | ')
      if (row) tableHead ??= splitAt(piece, /\n/g).find((line) => line.text.includes(' | '))!
      // a whole block with no cells means the table is over
      else if (piece.sep === '\n\n') tableHead = null
      // a chunk that starts mid-table would be numbers with no column names
      if (fresh === 0 && content && tableHead && !content.includes(tableHead.text)) {
        content = `${tableHead.text}\n${content}`
        at = [...offsets(tableHead), -1, ...at]
      }
      if (fresh === 0) chunkHeading = piece.heading
      if (content) at.push(...Array<number>(piece.sep.length).fill(-1))
      content += (content ? piece.sep : '') + piece.text
      at.push(...offsets(piece))
      fresh += piece.sep.length + piece.text.length
    }
    if (fresh > 0) flush()
  }
  return chunks
}

export function embedInput(filename: string, chunk: Chunk): string {
  const title = chunk.heading ? `${filename} > ${chunk.heading}` : filename
  return `${title}\n${chunk.content}`
}

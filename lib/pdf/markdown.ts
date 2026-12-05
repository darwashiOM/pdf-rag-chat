import type { TextItem } from '@/lib/types'

// Coordinates are PDF space, as unpdf gives them: y grows up the page.

// one per character: the item it came from and where in its str. null = text we added
type Src = { it: TextItem; c: number } | null
type Mapped = { text: string; src: Src[] }
type Line = Mapped & {
  items: TextItem[]
  x0: number
  x1: number
  y: number
  size: number
  row: boolean
  // baseline of the last line, when wrapped lines were folded into this one
  bottom?: number
}

// a run of the markdown and the box it was drawn in (still PDF space)
export type PdfSpan = { start: number; end: number; x: number; y: number; w: number; h: number }

const HEADING_RATIO = 1.15
const HEADING_MAX_LINE = 120
const HEADING_MAX_TOTAL = 200
const LINE_HEIGHT = 1.2
const PARA_GAP = 1.5
const CELL_GAP = 1.5

const BULLET = /^[•◦▪▫■□●○‣⁃∙·]\s*/
const NUMBERED = /^\d{1,2}[.)]\s+\S/

// "75years": typeset with a sliver of kerning where the space should be, too thin for pdf.js to see
const GLUED_UNIT = /(?<=\d)(?=(?:years?|months?|weeks?|days?|hours?)\b)/

// how tight a wrapped line sits under its row, in font sizes. rows of their own are further apart
const WRAP_GAP = 1.3

const blank = (it: TextItem) => it.str.trim() === ''
const bucket = (size: number) => Math.round(size * 2) / 2

// most common font size, weighted by characters
function commonSize(items: TextItem[]): number {
  const weight = new Map<number, number>()
  for (const it of items) {
    const b = bucket(it.fontSize)
    weight.set(b, (weight.get(b) ?? 0) + it.str.trim().length)
  }
  let best = 0
  for (const [size, w] of weight) if (w > (weight.get(best) ?? 0)) best = size
  return best
}

function append(to: Mapped, str: string, it?: TextItem, from = 0) {
  to.text += str
  for (let c = 0; c < str.length; c++) to.src.push(it ? { it, c: from + c } : null)
}

// collapse runs of whitespace and trim, keeping src in step
function squash(raw: Mapped): Mapped {
  const out: Mapped = { text: '', src: [] }
  for (let i = 0; i < raw.text.length; i++) {
    const space = /\s/.test(raw.text[i])
    if (space && (out.text === '' || out.text.endsWith(' '))) continue
    out.text += space ? ' ' : raw.text[i]
    out.src.push(raw.src[i])
  }
  if (out.text.endsWith(' ')) {
    out.text = out.text.slice(0, -1)
    out.src.pop()
  }
  return out
}

function buildLine(items: TextItem[]): Line {
  const sorted = [...items].sort((a, b) => a.x - b.x)
  const inked = sorted.filter((it) => !blank(it))
  const size = commonSize(inked)
  const raw: Mapped = { text: '', src: [] }
  let end = Infinity
  let row = false
  for (const it of sorted) {
    const gap = it.x - end
    // a wide gap means table cells, not words
    if (gap > CELL_GAP * it.fontSize && !blank(it)) {
      append(raw, ' | ')
      row = true
    } else if (gap > 0.15 * it.fontSize || (/^[≥≤]/.test(it.str) && /\w$/.test(raw.text))) {
      // a symbol set in its own font can sit flush against the word before it: "age≥75"
      append(raw, ' ')
    }
    if (blank(it)) append(raw, it.str)
    else {
      let c = 0
      for (const part of it.str.split(GLUED_UNIT)) {
        if (c) append(raw, ' ')
        append(raw, part, it, c)
        c += part.length
      }
    }
    if (!blank(it)) end = it.x + it.width
  }
  return {
    items,
    ...squash(raw),
    x0: Math.min(...inked.map((it) => it.x)),
    x1: Math.max(...inked.map((it) => it.x + it.width)),
    // superscripts sit higher, so take the baseline from the main size
    y: (inked.find((it) => bucket(it.fontSize) === size) ?? sorted[0]).y,
    size,
    row,
  }
}

function toLines(items: TextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x)
  const groups: TextItem[][] = []
  for (const it of sorted) {
    const group = groups.at(-1)
    // half a font size of slack keeps super/subscripts on their line
    if (group && group[0].y - it.y <= 0.5 * Math.max(group[0].fontSize, it.fontSize)) group.push(it)
    else groups.push([it])
  }
  return groups
    .filter((g) => !g.every(blank))
    .map(buildLine)
    .sort((a, b) => b.y - a.y)
}

type Cell = Mapped & { x0: number; x1: number }

function cellsOf(line: Mapped): Cell[] {
  const cells: Cell[] = []
  let from = 0
  for (const text of line.text.split(' | ')) {
    const src = line.src.slice(from, from + text.length)
    const its = src.flatMap((s) => (s ? [s.it] : []))
    cells.push({
      text,
      src,
      x0: Math.min(...its.map((it) => it.x)),
      x1: Math.max(...its.map((it) => it.x + it.width)),
    })
    from += text.length + 3
  }
  return cells
}

// "0.57 (0.25 to" or "Primary outcome:" can't be a whole cell
const unfinished = (text: string) => text.endsWith(':') || text.split('(').length > text.split(')').length

type OpenRow = { cells: Cell[]; gap: number; wrapped: boolean }

// the row's cell each piece of this line belongs under, or null if the line isn't the row wrapping.
// strict on purpose: gluing two real rows together would pair numbers with the wrong label
function wrapTargets(open: OpenRow, row: Line, line: Line, gap: number): Cell[] | null {
  if (line.size !== row.size || gap <= 0 || gap > WRAP_GAP * row.size || gap >= 0.85 * open.gap) return null
  const pieces = cellsOf(line)
  if (pieces.length >= open.cells.length) return null
  const under = pieces.map((p) => open.cells.filter((c) => p.x0 < c.x1 && p.x1 > c.x0))
  if (under.some((cells) => cells.length !== 1)) return null
  const targets = under.map((cells) => cells[0])
  if (new Set(targets).size !== targets.length) return null
  return open.wrapped || targets.some((c) => unfinished(c.text)) ? targets : null
}

// a table cell that wraps comes out as extra lines under its row: put each piece back in its column,
// so a P value stays with the row it belongs to
function foldWrappedCells(lines: Line[]): Line[] {
  const out: Line[] = []
  let open: OpenRow | null = null
  let prev: Line | null = null
  for (const line of lines) {
    const gap = prev ? prev.y - line.y : Infinity
    const row = out.at(-1)
    const targets = open && row ? wrapTargets(open, row, line, gap) : null
    if (open && row && targets) {
      cellsOf(line).forEach((piece, i) => {
        const cell = targets[i]
        append(cell, ' ')
        cell.text += piece.text
        cell.src.push(...piece.src)
        cell.x0 = Math.min(cell.x0, piece.x0)
        cell.x1 = Math.max(cell.x1, piece.x1)
      })
      open.wrapped = true
      const joined: Mapped = { text: '', src: [] }
      open.cells.forEach((cell, i) => {
        if (i) append(joined, ' | ')
        joined.text += cell.text
        joined.src.push(...cell.src)
      })
      out[out.length - 1] = {
        ...row,
        ...joined,
        items: [...row.items, ...line.items],
        x0: Math.min(row.x0, line.x0),
        x1: Math.max(row.x1, line.x1),
        bottom: line.y,
      }
    } else {
      out.push(line)
      open = line.row ? { cells: cellsOf(line), gap, wrapped: false } : null
    }
    prev = line
  }
  return out
}

// x of the empty strip between two text columns, if the page has one
function findGutter(items: TextItem[]): number | null {
  const chars = items.reduce((n, it) => n + it.str.length, 0)
  const rows = new Set(items.map((it) => Math.round(it.y))).size
  const from = Math.ceil(Math.min(...items.map((it) => it.x)))
  const to = Math.floor(Math.max(...items.map((it) => it.x + it.width)))

  let best: { start: number; len: number } | null = null
  let run: { start: number; len: number } | null = null
  for (let x = from; x <= to; x++) {
    const left: TextItem[] = []
    const right: TextItem[] = []
    let crossing = 0
    for (const it of items) {
      if (it.x + it.width <= x) left.push(it)
      else if (it.x >= x) right.push(it)
      else crossing++
    }
    // full-width lines may cross (titles, figures), but not most of the page
    const ok = crossing <= rows * 0.5 && [left, right].every((side) => isColumn(side, chars))
    if (!ok) run = null
    else if (run) run.len++
    else run = { start: x, len: 1 }
    if (run && (!best || run.len > best.len)) best = run
  }
  return best && best.len >= 4 ? best.start + best.len / 2 : null
}

// a real column is mostly long runs of text; table cells are short
function isColumn(side: TextItem[], pageChars: number): boolean {
  const count = (its: TextItem[]) => its.reduce((n, it) => n + it.str.length, 0)
  const chars = count(side)
  return chars >= pageChars * 0.15 && count(side.filter((it) => it.str.length >= 20)) >= chars * 0.6
}

// lines top to bottom, left column before right when there are two
function readingOrder(items: TextItem[]): Line[] {
  const inked = items.filter((it) => !blank(it))
  if (!inked.length) return []
  const gutter = findGutter(inked)
  if (gutter === null) return toLines(items)

  const leftOf = (it: TextItem) => it.x + it.width / 2 < gutter
  const right = toLines(items.filter((it) => !leftOf(it)))
  const rows: { line: Line; side: 'left' | 'right' | 'full' }[] = []

  for (const line of toLines(items.filter(leftOf))) {
    // text that runs straight through the gutter is one full-width line
    const i = right.findIndex(
      (r) => Math.abs(r.y - line.y) < 0.5 * line.size && r.x0 - line.x1 < 0.6 * line.size,
    )
    if (i >= 0) rows.push({ line: buildLine([...line.items, ...right.splice(i, 1)[0].items]), side: 'full' })
    else rows.push({ line, side: line.x1 > gutter + 1 ? 'full' : 'left' })
  }
  for (const line of right) rows.push({ line, side: line.x0 < gutter - 1 ? 'full' : 'right' })
  rows.sort((a, b) => b.line.y - a.line.y)

  const out: Line[] = []
  let left: Line[] = []
  let rightBand: Line[] = []
  const flush = () => {
    out.push(...left, ...rightBand)
    left = []
    rightBand = []
  }
  for (const { line, side } of rows) {
    if (side === 'left') left.push(line)
    else if (side === 'right') rightBand.push(line)
    else {
      flush()
      out.push(line)
    }
  }
  flush()
  return out
}

// hyphenated words as the document itself writes them mid-line, e.g. "high-dose"
export function compoundsIn(strs: string[]): Set<string> {
  const found = new Set<string>()
  for (const str of strs) {
    // lookahead so "intention-to-treat" gives both of its pairs
    for (const m of str.matchAll(/[a-z]+(?=-([a-z]+))/gi)) found.add(`${m[0]}-${m[1]}`.toLowerCase())
  }
  return found
}

// "high-" + "dose" keeps its hyphen if the document writes high-dose elsewhere; "vita-" + "min" doesn't
function realHyphen(text: string, next: string, compounds: Set<string>): boolean {
  const left = /[a-z]+(?=-$)/i.exec(text)
  const right = /^[a-z]+/.exec(next)
  return !!left && !!right && compounds.has(`${left[0]}-${right[0]}`.toLowerCase())
}

function joinLines(lines: Line[], compounds: Set<string>): Mapped {
  const out: Mapped = { text: '', src: [] }
  let prev: Line | null = null
  for (const line of lines) {
    // table rows stay one per line
    if (prev && (prev.row || line.row)) append(out, '\n')
    else if (/[a-z]-$/.test(out.text) && /^[a-z]/.test(line.text) && !realHyphen(out.text, line.text, compounds)) {
      out.text = out.text.slice(0, -1)
      out.src.pop()
    } else if (prev && !out.text.endsWith('-')) append(out, ' ')
    out.text += line.text
    out.src.push(...line.src)
    prev = line
  }
  return out
}

// rough share of an item's width per character, so a cut inside an item lands near the right letter
function charWidth(ch: string): number {
  if (/[ilj.,;:'|!\s()[\]]/.test(ch)) return 0.5
  if (/[mwMW]/.test(ch)) return 1.5
  return /[A-Z]/.test(ch) ? 1.2 : 1
}

// one span per word, so cutting a sentence out of a line only ever cuts between words
function toSpans({ text, src }: Mapped): PdfSpan[] {
  const spans: PdfSpan[] = []
  // running width of each item's characters, as a share of the item
  const sums = new Map<TextItem, number[]>()
  const upTo = (it: TextItem, c: number) => {
    let sum = sums.get(it)
    if (!sum) {
      sum = [0]
      for (let k = 0; k < it.str.length; k++) sum.push(sum[k] + charWidth(it.str[k]))
      sums.set(it, sum)
    }
    return (it.width * sum[c]) / sum[it.str.length]
  }
  let i = 0
  while (i < src.length) {
    const first = src[i]
    if (!first || text[i] === ' ') {
      i++
      continue
    }
    let j = i + 1
    while (text[j] !== ' ' && src[j]?.it === first.it && src[j]!.c === src[j - 1]!.c + 1) j++
    const { it } = first
    const from = upTo(it, first.c)
    spans.push({
      start: i,
      end: j,
      x: it.x + from,
      w: upTo(it, src[j - 1]!.c + 1) - from,
      // y is the baseline: leave room for descenders below and capitals above
      y: it.y - 0.25 * it.fontSize,
      h: 1.1 * it.fontSize,
    })
    i = j
  }
  return spans
}

export function pageToMarkdown(items: TextItem[], compounds = new Set<string>()): string {
  return pageToMarkdownWithMap(items, compounds).markdown
}

// same markdown, plus where each run of it sits on the page
export function pageToMarkdownWithMap(
  items: TextItem[],
  compounds = new Set<string>(),
): { markdown: string; spans: PdfSpan[] } {
  const lines = foldWrappedCells(readingOrder(items.filter((it) => it.str !== '')))
  if (!lines.length) return { markdown: '', spans: [] }
  const body = commonSize(lines.flatMap((l) => l.items))

  const blocks: Line[][] = []
  let prev: Line | null = null
  for (const line of lines) {
    const gap = prev ? (prev.bottom ?? prev.y) - line.y : 0
    const sameBlock =
      prev &&
      line.size === prev.size &&
      !BULLET.test(line.text) &&
      !NUMBERED.test(line.text) &&
      // negative gap means we jumped to the top of the next column
      gap >= 0 &&
      gap <= PARA_GAP * LINE_HEIGHT * line.size
    if (sameBlock) blocks.at(-1)!.push(line)
    else blocks.push([line])
    prev = line
  }

  const parts = blocks.map((block) => {
    const { text, src } = joinLines(block, compounds)
    const size = block[0].size
    const bullet = BULLET.exec(text)
    if (bullet) {
      const cut = bullet[0].length
      return { kind: 'list', text: '- ' + text.slice(cut), src: [null, null, ...src.slice(cut)], size }
    }
    if (NUMBERED.test(text)) return { kind: 'list', text, src, size }
    const heading =
      size >= HEADING_RATIO * body &&
      !block.some((l) => l.row) &&
      text.length < HEADING_MAX_TOTAL &&
      block.every((l) => l.text.length < HEADING_MAX_LINE) &&
      // a sentence break inside means it's a stray bit of larger body text
      !/[a-z)\]]\.\s+[A-Z]/.test(text)
    return { kind: heading ? 'heading' : 'para', text, src, size }
  })

  const top = Math.max(...parts.filter((p) => p.kind === 'heading').map((p) => p.size))
  const md: Mapped = { text: '', src: [] }
  parts.forEach((part, i) => {
    if (i > 0) append(md, part.kind === 'list' && parts[i - 1].kind === 'list' ? '\n' : '\n\n')
    if (part.kind === 'heading') append(md, part.size === top ? '# ' : '## ')
    md.text += part.text
    md.src.push(...part.src)
  })
  return { markdown: md.text, spans: toSpans(md) }
}

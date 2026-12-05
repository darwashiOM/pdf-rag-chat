import type { Highlight, Rect, Sentence, Span } from '@/lib/types'

// Highlights never search the page for words. Every sentence of a chunk gets its boxes
// saved at ingest, and a citation picks among the sentences of the chunk it cites.

// a period after one of these doesn't end a sentence
const ABBREV = new Set([
  'e.g', 'i.e', 'vs', 'fig', 'figs', 'al', 'dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'approx', 'ref', 'refs',
  'eq', 'cf', 'ca', 'resp', 'suppl', 'vol', 'pp', 'p', 'inc', 'ltd', 'jr', 'sr', 'tab', 'sec', 'ed', 'eds',
])

function endsSentence(before: string, next: string): boolean {
  // a sentence doesn't start with a lowercase letter or more punctuation
  if (/[a-z,;:)\]]/.test(next)) return false
  const words = before.split(/\s+/)
  const word = words.at(-1)!.replace(/^[("'“‘[]+/, '')
  const lower = word.toLowerCase()
  if (ABBREV.has(lower)) return false
  // "No. 5", but "the answer was no. Then"
  if (lower === 'no' && /\d/.test(next)) return false
  // U.S, b.i.d
  if (/^([a-z]\.)+[a-z]$/i.test(word)) return false
  // "1." opening a list item or heading
  if (/^\d+$/.test(word) && !/[a-z0-9]/i.test(words.slice(0, -1).join(''))) return false
  // an initial ("St. Cyr S. Barbee"), unless a lowercase word leads up to it ("vitamin D. The")
  if (/^[A-Z]$/.test(word) && !/^[a-z]/.test(words.at(-2) ?? '')) return false
  return true
}

// [start, end) of every sentence. each line is its own unit, so table rows and list items stay whole
export function splitSentences(text: string): [number, number][] {
  const out: [number, number][] = []
  const push = (start: number, end: number) => {
    const part = text.slice(start, end)
    const trimmed = part.trim()
    if (trimmed) out.push([start + part.indexOf(trimmed), start + part.indexOf(trimmed) + trimmed.length])
  }
  let lineStart = 0
  for (const line of text.split('\n')) {
    let from = 0
    if (!line.includes(' | ')) {
      for (const m of line.matchAll(/([.!?]+["'”’)\]]*)\s+/g)) {
        const end = m.index + m[1].length
        const dot = m[1].startsWith('.') && !m[1].startsWith('..')
        if (dot && !endsSentence(line.slice(from, m.index), line[m.index + m[0].length] ?? '')) continue
        push(lineStart + from, lineStart + end)
        from = end
      }
    }
    push(lineStart + from, lineStart + line.length)
    lineStart += line.length + 1
  }
  return out
}

const PAD_X = 0.003
const round = (n: number) => Math.round(n * 1e4) / 1e4

// boxes for some ranges of a page's markdown, one per line of text
export function rectsFor(spans: Span[], ranges: [number, number][]): Rect[] {
  const out: Rect[] = []
  for (const [a, b] of ranges) {
    for (const s of spans) {
      const from = Math.max(a, s.start)
      const to = Math.min(b, s.end)
      if (from >= to) continue
      const per = s.w / (s.end - s.start)
      const r = { x: s.x + (from - s.start) * per, y: s.y, w: (to - from) * per, h: s.h }
      const last = out.at(-1)
      // spans come in reading order, so the next one on the same line belongs to the same box
      const overlap = last ? Math.min(last.y + last.h, r.y + r.h) - Math.max(last.y, r.y) : 0
      if (last && overlap > 0.5 * Math.min(last.h, r.h)) {
        const x = Math.min(last.x, r.x)
        const y = Math.min(last.y, r.y)
        last.w = Math.max(last.x + last.w, r.x + r.w) - x
        last.h = Math.max(last.y + last.h, r.y + r.h) - y
        last.x = x
        last.y = y
      } else out.push(r)
    }
  }
  return out.map((r) => {
    const x = Math.max(0, r.x - PAD_X)
    const y = Math.max(0, r.y)
    return { x: round(x), y: round(y), w: round(Math.min(1, r.x + r.w + PAD_X) - x), h: round(Math.min(1, r.y + r.h) - y) }
  })
}

const STOP = new Set(
  'a an the of to in on for and or with by at as is are was were be been it its this that these those from than not which who had has have but if into their there also can may should would will'.split(' '),
)
const UNITS = new Set(
  'mg g kg mcg µg μg ml l dl iu mmol nmol ng mm hg cm im iv day hour week month year'.split(' '),
)
const HIGH = 0.4
const isNumber = (t: string) => /^\d/.test(t)

// lowercase content tokens: numbers without thousands commas, words cut to a rough stem
// so "pharyngeal" meets "pharynx" and "recommends" meets "recommended"
function tokens(text: string): Set<string> {
  const clean = text
    .toLowerCase()
    // citation markers aren't figures
    .replace(/\[\d+\]/g, ' ')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
  const out = new Set<string>()
  for (const t of clean.match(/\d+(?:\.\d+)?|[a-zµμ]+/g) ?? []) {
    const word = /^[a-zµμ]{4,}$/.test(t) && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t
    if (!STOP.has(word)) out.add(isNumber(word) ? word : word.slice(0, 6))
  }
  return out
}

// which sentence(s) of one chunk best support the claim. only ever looks inside that chunk
export function pickSentences(
  claim: string,
  sentences: Sentence[],
): { indexes: number[]; confidence: 'high' | 'low' } {
  const want = tokens(claim)
  const have = sentences.map((s) => tokens(s.text))

  // figures count most, then units, and a word few sentences share beats one they all have
  const weight = new Map<string, number>()
  let total = 0
  for (const t of want) {
    const df = have.filter((h) => h.has(t)).length
    const base = isNumber(t) ? 3 : UNITS.has(t) ? 2 : 1
    const w = base * (df ? 1 + Math.log(sentences.length / df) : 1)
    weight.set(t, w)
    total += w
  }
  if (!total || !sentences.length) return { indexes: [], confidence: 'low' }

  const score = (...idx: number[]) => {
    let sum = 0
    for (const [t, w] of weight) if (idx.some((i) => have[i].has(t))) sum += w
    return sum / total
  }
  const figures = (...idx: number[]) => [...want].filter((t) => isNumber(t) && idx.some((i) => have[i].has(t))).length

  let best = [0]
  for (let i = 1; i < sentences.length; i++) if (score(i) > score(...best)) best = [i]
  if (score(...best) === 0) return { indexes: [], confidence: 'low' }

  // the same statement can be in a chunk more than once. go by what leads up to each copy,
  // and if that doesn't settle it mark them all rather than whichever came first
  const top = score(...best)
  const ties = sentences.map((_, i) => i).filter((i) => score(i) > top - 1e-9)
  if (ties.length > 1) {
    const context = (i: number) => score(...[i - 2, i - 1, i].filter((j) => j >= 0))
    const most = Math.max(...ties.map(context))
    best = ties.filter((i) => context(i) > most - 1e-9)
  }

  // two neighbours win only when the claim's figures are split across them
  const single = best
  for (let i = 0; single.length === 1 && i + 1 < sentences.length; i++) {
    const pair = [i, i + 1]
    if (figures(...pair) > Math.max(figures(i), figures(i + 1), figures(...single)) && score(...pair) > score(...best)) {
      best = pair
    }
  }
  // a lone shared number proves nothing: "NNT was 21" isn't the row with 21/126 in it
  const words = [...want].filter((t) => !isNumber(t))
  const wordHit = !words.length || words.some((t) => best.some((i) => have[i].has(t)))
  return { indexes: best, confidence: score(...best) >= HIGH && wordHit ? 'high' : 'low' }
}

// a line that starts in the top or bottom strip of the page is a running head or footer
const inMargin = (r: Rect) => r.y < 0.06 || r.y > 0.94

// what the api sends back, minus the page. null = the document was indexed before positions were saved
export function highlightFor(claim: string, sentences: Sentence[] | null): Omit<Highlight, 'page'> {
  if (!sentences?.length) return { rects: [], sentence: '', confidence: 'low', fallback: true }
  const { indexes, confidence } = pickSentences(claim, sentences)
  const picked = indexes.map((i) => sentences[i])
  const rects = picked.flatMap((s) => s.rects)
  const sentence = [...new Set(picked.map((s) => s.text))].join(' ')
  // low confidence still marks the one sentence: the closest match, and the ui says so
  if (rects.length) return { rects, sentence, confidence, fallback: false }
  // nothing matched, or the sentence came from an image: mark the passage, minus the page furniture
  const all = sentences.flatMap((s) => s.rects)
  const body = all.filter((r) => !inMargin(r))
  return { rects: body.length ? body : all, sentence, confidence, fallback: true }
}

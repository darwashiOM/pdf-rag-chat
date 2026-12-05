// pure helpers for scripts/coverage.ts

// pipes go so a table row matches however its cells were joined
export function normalise(s: string): string {
  return s.toLowerCase().replace(/\|/g, ' ').replace(/\s+/g, ' ').trim()
}

export function contains(haystack: string, needle: string): boolean {
  const n = normalise(needle)
  return n !== '' && normalise(haystack).includes(n)
}

function countWords(s: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const w of normalise(s).split(' ')) if (w) counts.set(w, (counts.get(w) ?? 0) + 1)
  return counts
}

// share of the page's words (with repeats) that show up in its chunks, 0..1
export function wordCoverage(pageText: string, chunkTexts: string[]): number {
  const page = countWords(pageText)
  const chunks = countWords(chunkTexts.join(' '))
  let total = 0
  let found = 0
  for (const [word, n] of page) {
    total += n
    found += Math.min(n, chunks.get(word) ?? 0)
  }
  return total === 0 ? 1 : found / total
}

// chunk_index should be exactly 0..n-1
export function indexProblems(indexes: number[]): string[] {
  const seen = new Set<number>()
  const problems: string[] = []
  for (const i of [...indexes].sort((a, b) => a - b)) {
    if (seen.has(i)) problems.push(`duplicate ${i}`)
    seen.add(i)
  }
  for (let i = 0; i < indexes.length; i++) if (!seen.has(i)) problems.push(`missing ${i}`)
  return problems
}

type Box = { x: number; y: number; w: number; h: number }

// what's wrong with a chunk's saved sentence positions, or null
export function sentenceProblem(
  sentences: { text: string; rects: Box[] }[] | null,
  content: string,
): string | null {
  if (!sentences?.length) return 'has no sentences saved'
  const rects = sentences.flatMap((s) => s.rects)
  const inside = (r: Box) => r.x >= 0 && r.y >= 0 && r.w > 0 && r.h > 0 && r.x + r.w <= 1.0001 && r.y + r.h <= 1.0001
  if (!rects.every(inside)) return 'has a box outside the page'
  // text read off an image has no positions, anything else must
  const boxless = sentences.filter((s) => s.rects.length === 0)
  if (boxless.length && !content.includes('Image text (OCR):')) return `has ${boxless.length} sentences without a box`
  if (rects.length === 0 && !content.startsWith('Image text (OCR):')) return 'has no boxes at all'
  return null
}

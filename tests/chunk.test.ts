import { describe, expect, it } from 'vitest'
import { chunkPages, embedInput } from '@/lib/chunk'
import type { PageText } from '@/lib/types'

// numbered sentences so every one is unique
function sentences(n: number, tag: string): string {
  return Array.from(
    { length: n },
    (_, i) => `Sentence ${tag}${i} reports the dose given to patients in that group of the trial.`,
  ).join(' ')
}

function paragraphs(n: number, tag: string): string {
  return Array.from({ length: n }, (_, i) => sentences(6, `${tag}${i}-`)).join('\n\n')
}

const pages: PageText[] = [
  { page: 1, markdown: `# Methods\n\n${paragraphs(12, 'a')}` },
  { page: 2, markdown: '   \n\n  ' },
  { page: 3, markdown: sentences(80, 'c') },
  { page: 4, markdown: `Intro words before the heading.\n\n## Results\n\n${paragraphs(2, 'd')}` },
  { page: 5, markdown: 'A short last page.' },
]

describe('chunkPages', () => {
  const chunks = chunkPages(pages)

  it('returns nothing for no pages', () => {
    expect(chunkPages([])).toEqual([])
  })

  it('keeps every chunk inside its source page', () => {
    expect(chunks.length).toBeGreaterThan(5)
    for (const c of chunks) {
      const src = pages.find((p) => p.page === c.page)!.markdown
      // skip the overlap prefix: the last sentence is always new text
      const last = c.content.split(/(?<=\.)\s+/).at(-1)!
      expect(src).toContain(last)
    }
    const marker = (tag: string) => chunks.filter((c) => c.content.includes(`Sentence ${tag}`)).map((c) => c.page)
    expect(new Set(marker('a'))).toEqual(new Set([1]))
    expect(new Set(marker('c'))).toEqual(new Set([3]))
    expect(new Set(marker('d'))).toEqual(new Set([4]))
  })

  it('never goes over 2,400 characters', () => {
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(2400)
  })

  it('fills chunks close to the target on a long page', () => {
    const onPage3 = chunks.filter((c) => c.page === 3)
    expect(onPage3.length).toBeGreaterThan(2)
    expect(onPage3[0].content.length).toBeGreaterThan(1500)
  })

  it('shares overlap text between consecutive chunks on a page', () => {
    for (const page of [1, 3]) {
      const onPage = chunks.filter((c) => c.page === page)
      expect(onPage.length).toBeGreaterThan(1)
      for (let i = 1; i < onPage.length; i++) {
        const tail = onPage[i - 1].content.slice(-80)
        expect(onPage[i].content).toContain(tail)
      }
    }
  })

  it('does not carry overlap across a page break', () => {
    const first = chunks.find((c) => c.page === 3)!
    expect(first.content.startsWith('Sentence c0 ')).toBe(true)
  })

  it('loses no text', () => {
    const all = chunks.map((c) => c.content).join(' ')
    for (const tag of ['a0-0', 'a11-5', 'c0', 'c79', 'd1-5']) expect(all).toContain(`Sentence ${tag} `)
  })

  it('gives no chunks for a whitespace-only page', () => {
    expect(chunks.some((c) => c.page === 2)).toBe(false)
    expect(chunkPages([{ page: 1, markdown: ' \n\n\t ' }])).toEqual([])
  })

  it('carries the nearest heading, across pages when needed', () => {
    for (const c of chunks.filter((c) => c.page === 1 || c.page === 3)) expect(c.heading).toBe('Methods')
    const page4 = chunks.filter((c) => c.page === 4)
    expect(page4[0].heading).toBe('Methods')
    expect(chunks.find((c) => c.page === 5)!.heading).toBe('Results')
  })

  it('has a null heading before any heading is seen', () => {
    expect(chunkPages([{ page: 1, markdown: 'Just text.' }])[0].heading).toBeNull()
  })

  it('splits text with no sentence breaks', () => {
    const out = chunkPages([{ page: 1, markdown: 'word '.repeat(1500) }, { page: 2, markdown: 'x'.repeat(5000) }])
    expect(out.length).toBeGreaterThan(4)
    for (const c of out) expect(c.content.length).toBeLessThanOrEqual(2400)
    expect(out.filter((c) => c.page === 2).map((c) => c.content.length).reduce((a, b) => a + b)).toBeGreaterThanOrEqual(5000)
  })

  it('is deterministic', () => {
    expect(chunkPages(pages)).toEqual(chunks)
  })

  it('numbers chunks 0..n-1 over the whole document', () => {
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i))
  })
})

describe('embedInput', () => {
  it('prefixes filename and heading', () => {
    expect(embedInput('trial.pdf', { page: 1, chunkIndex: 0, heading: 'Methods', content: 'Body.' })).toBe(
      'trial.pdf > Methods\nBody.',
    )
  })

  it('leaves the heading out when there is none', () => {
    expect(embedInput('trial.pdf', { page: 1, chunkIndex: 0, heading: null, content: 'Body.' })).toBe(
      'trial.pdf\nBody.',
    )
  })
})

describe('tables split across chunks', () => {
  const head = 'Measure | High-dose group | Standard-dose group'
  const rows = Array.from({ length: 80 }, (_, i) => `Measure number ${i} | ${i} (10) | ${i + 1} (12)`)
  const after = sentences(30, 'z')
  const chunks = chunkPages([{ page: 1, markdown: `Table 1. Baseline.\n\n${head}\n${rows.join('\n')}\n\n${after}` }])
  const table = chunks.filter((c) => c.content.includes('Measure number'))

  it('repeats the column names in every chunk of the table', () => {
    expect(table.length).toBeGreaterThan(1)
    for (const c of table) expect(c.content.split(head).length - 1).toBe(1)
    expect(table[1].content.startsWith(head)).toBe(true)
  })

  it('stops once the table is over', () => {
    const prose = chunks.filter((c) => !c.content.includes('Measure number'))
    expect(prose.length).toBeGreaterThan(0)
    for (const c of prose) expect(c.content).not.toContain(head)
  })
})

import { describe, expect, it } from 'vitest'
import { compoundsIn, pageToMarkdown } from '@/lib/pdf/markdown'
import type { TextItem } from '@/lib/types'

// y is PDF space: bigger is higher on the page
function item(str: string, x: number, y: number, fontSize = 10): TextItem {
  return { str, x, y, width: str.length * fontSize * 0.5, fontSize }
}

// a column of body lines, 12pt apart, starting at y
function column(lines: string[], x: number, y: number): TextItem[] {
  return lines.map((s, i) => item(s, x, y - i * 12))
}

const body = [
  item('Patients were randomly assigned to one of two groups.', 50, 700),
  item('The primary outcome was mortality at fourteen days.', 50, 688),
]

describe('pageToMarkdown', () => {
  it('returns an empty string for no items', () => {
    expect(pageToMarkdown([])).toBe('')
  })

  it('returns an empty string when every item is blank', () => {
    expect(pageToMarkdown([item('', 50, 700), item('   ', 50, 688)])).toBe('')
  })

  it('turns a larger line into a # heading', () => {
    const md = pageToMarkdown([item('Methods', 50, 730, 16), ...body])
    expect(md.split('\n')[0]).toBe('# Methods')
  })

  it('uses ## for heading sizes below the largest', () => {
    const md = pageToMarkdown([
      item('Vitamin D trial', 50, 760, 20),
      item('Methods', 50, 730, 14),
      ...body,
    ])
    expect(md).toContain('# Vitamin D trial')
    expect(md).toContain('## Methods')
  })

  it('joins a heading that wraps onto a second line', () => {
    const md = pageToMarkdown([
      item('High-dose versus standard-dose', 50, 760, 18),
      item('vitamin D supplementation', 50, 738, 18),
      ...body,
    ])
    expect(md.split('\n')[0]).toBe('# High-dose versus standard-dose vitamin D supplementation')
  })

  it('keeps long runs of larger text as a paragraph', () => {
    const big = Array.from({ length: 6 }, (_, i) =>
      item('This sentence is set a little larger than the small print below it.', 50, 700 - i * 14, 12),
    )
    const small = Array.from({ length: 12 }, (_, i) =>
      item('Small print line with plenty of characters so it is the most common size here.', 50, 500 - i * 10, 8),
    )
    expect(pageToMarkdown([...big, ...small])).not.toContain('#')
  })

  it('merges two close lines into one paragraph', () => {
    expect(pageToMarkdown(body)).toBe(
      'Patients were randomly assigned to one of two groups. The primary outcome was mortality at fourteen days.',
    )
  })

  it('puts a blank line where there is a vertical gap', () => {
    const md = pageToMarkdown([...body, item('A second paragraph starts here.', 50, 650)])
    expect(md.split('\n\n')).toEqual([
      'Patients were randomly assigned to one of two groups. The primary outcome was mortality at fourteen days.',
      'A second paragraph starts here.',
    ])
  })

  it('sorts items by position, not input order', () => {
    const shuffled = [
      item('fourteen days.', 123, 688),
      item('Patients were', 50, 700),
      item('The outcome at', 50, 688),
      item('randomly assigned.', 118, 700),
    ]
    expect(pageToMarkdown(shuffled)).toBe('Patients were randomly assigned. The outcome at fourteen days.')
  })

  it('keeps a superscript on its own line of text', () => {
    const md = pageToMarkdown([
      item('Sancta St. Cyr, MD', 50, 700, 9),
      item('1', 131, 703, 6),
      item('; Lindley Barbee, MD', 134, 700, 9),
    ])
    expect(md).toBe('Sancta St. Cyr, MD1; Lindley Barbee, MD')
  })

  it('rejoins a word hyphenated across lines', () => {
    const md = pageToMarkdown([
      item('a cause of pelvic inflamma-', 50, 700),
      item('tory disease and infertility', 50, 688),
    ])
    expect(md).toBe('a cause of pelvic inflammatory disease and infertility')
  })

  it('keeps a line-end hyphen the document also writes mid-line', () => {
    const items = [
      item('high-dose vitamin D3 was given once; early administration of high-', 50, 700),
      item('dose versus standard-dose vitamin D3 improved supple-', 50, 688),
      item('mentation outcomes', 50, 676),
    ]
    const md = pageToMarkdown(items, compoundsIn(items.map((it) => it.str)))
    expect(md).toContain('administration of high-dose versus')
    expect(md).toContain('supplementation outcomes')
  })

  it('finds every pair in a longer compound', () => {
    expect([...compoundsIn(['the Intention-to-treat population'])]).toEqual(['intention-to', 'to-treat'])
  })

  it('keeps the hyphen when the break is not inside a word', () => {
    const md = pageToMarkdown([item('older adults with COVID-', 50, 700), item('19 were enrolled', 50, 688)])
    expect(md).toBe('older adults with COVID-19 were enrolled')
  })

  it('turns bullet glyphs into list items', () => {
    const md = pageToMarkdown([
      item('• Ceftriaxone 500 mg as a single dose', 50, 700),
      item('for persons under 150 kg', 58, 688),
      item('• Ceftriaxone 1 g for persons over 150 kg', 50, 676),
    ])
    expect(md).toBe(
      '- Ceftriaxone 500 mg as a single dose for persons under 150 kg\n- Ceftriaxone 1 g for persons over 150 kg',
    )
  })

  it('keeps numbered lines as list items', () => {
    const md = pageToMarkdown([item('1. Screen all patients', 50, 700), item('2. Treat within 72 hours', 50, 688)])
    expect(md).toBe('1. Screen all patients\n2. Treat within 72 hours')
  })

  it('reads the left column before the right one', () => {
    const left = column(
      Array.from({ length: 8 }, (_, i) => `Left column line number ${i} of the text.`),
      40,
      700,
    )
    const right = column(
      Array.from({ length: 8 }, (_, i) => `Right column line number ${i} of the text.`),
      320,
      700,
    )
    const md = pageToMarkdown([...right, ...left])
    expect(md.indexOf('Left column line number 7')).toBeLessThan(md.indexOf('Right column line number 0'))
    expect(md).not.toMatch(/Left column line number 0 of the text\. Right/)
  })

  it('keeps a full-width title above both columns', () => {
    const left = column(
      Array.from({ length: 8 }, (_, i) => `Left column line number ${i} of the text.`),
      40,
      700,
    )
    const right = column(
      Array.from({ length: 8 }, (_, i) => `Right column line number ${i} of the text.`),
      320,
      700,
    )
    const title = item('Update to the treatment guidelines for gonococcal infection', 60, 740, 16)
    const md = pageToMarkdown([...left, ...right, title])
    expect(md.startsWith('# Update to the treatment guidelines for gonococcal infection\n\n')).toBe(true)
  })

  it('keeps table rows on their own lines with cells marked', () => {
    const md = pageToMarkdown([
      item('Table 1. Baseline characteristics of the participants in each group.', 50, 730),
      item('Female sex', 50, 700),
      item('148 (58)', 300, 700),
      item('66 (52)', 420, 700),
      item('Living at home', 50, 688),
      item('131 (52)', 300, 688),
      item('64 (50)', 420, 688),
    ])
    expect(md).toContain('Female sex | 148 (58) | 66 (52)\nLiving at home | 131 (52) | 64 (50)')
  })

  it('does not split a single column of text', () => {
    const lines = column(
      Array.from({ length: 6 }, (_, i) => `Line ${i} runs the whole width of the page without any gutter in it.`),
      40,
      700,
    )
    expect(pageToMarkdown(lines).split('\n')).toHaveLength(1)
  })
})

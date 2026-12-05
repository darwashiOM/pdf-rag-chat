import { describe, expect, it } from 'vitest'
import { compoundsIn, pageToMarkdown, pageToMarkdownWithMap } from '@/lib/pdf/markdown'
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

describe('spaces the pdf left out', () => {
  it('puts a space before a unit glued to its number', () => {
    expect(pageToMarkdown([item('were aged 75years and older, followed for 28days', 50, 700)])).toBe(
      'were aged 75 years and older, followed for 28 days',
    )
  })

  it('leaves words that only look like a unit alone', () => {
    expect(pageToMarkdown([item('see 7daysaweek.example and COVID-19', 50, 700)])).toBe('see 7daysaweek.example and COVID-19')
  })

  it('puts a space before a ≥ that sits flush against a word', () => {
    const md = pageToMarkdown([item('risk factors: age', 50, 700), item('≥', 135, 700), item('75years,', 140, 700)])
    expect(md).toBe('risk factors: age ≥75 years,')
  })
})

describe('wrapped table cells', () => {
  // 8pt text: lines of one cell are 9.5 apart, rows 12.5
  const cell = (str: string, x: number, y: number) => item(str, x, y, 8)
  const caption = cell('Table 2. Effect of allocation on the primary and secondary outcomes of the trial.', 36, 660)
  const wrappedRow = (y: number, p: string) => [
    cell('Primary outcome:', 36, y),
    cell('8/127 (6)', 150, y),
    cell('14/127 (11)', 240, y),
    cell('0.57 (0.25 to', 318, y),
    cell('0.39 (0.16 to 0.99)', 500, y),
    cell('14-day overall', 36, y - 9.5),
    cell('1.32) 0.19', 322, y - 9.5),
    cell(p, 520, y - 9.5),
    cell('mortality', 36, y - 19),
  ]

  it('puts each wrapped piece back in its column', () => {
    const md = pageToMarkdown([caption, ...wrappedRow(640, '0.049'), ...wrappedRow(608.5, '0.03')])
    expect(md.split('\n').slice(-2)).toEqual([
      'Primary outcome: 14-day overall mortality | 8/127 (6) | 14/127 (11) | 0.57 (0.25 to 1.32) 0.19 | 0.39 (0.16 to 0.99) 0.049',
      'Primary outcome: 14-day overall mortality | 8/127 (6) | 14/127 (11) | 0.57 (0.25 to 1.32) 0.19 | 0.39 (0.16 to 0.99) 0.03',
    ])
  })

  it('maps the folded pieces to where they are drawn', () => {
    const { markdown, spans } = pageToMarkdownWithMap([caption, ...wrappedRow(640, '0.049')])
    const at = markdown.indexOf('0.049')
    const span = spans.find((s) => s.start === at)!
    expect(span.x).toBe(520)
    expect(span.y).toBeCloseTo(640 - 9.5 - 2, 5)
  })

  it('never glues separate rows together, however tight they are', () => {
    // a compact table with an empty cell: fewer cells and a small gap, but nothing left unfinished
    const md = pageToMarkdown([
      caption,
      cell('Ceftriaxone', 36, 640),
      cell('500 mg', 200, 640),
      cell('single dose', 320, 640),
      cell('Cefixime', 36, 630.5),
      cell('800 mg', 200, 630.5),
      cell('Gentamicin', 36, 621),
      cell('240 mg', 200, 621),
      cell('single dose', 320, 621),
    ])
    expect(md).toContain('Ceftriaxone | 500 mg | single dose\nCefixime | 800 mg\nGentamicin | 240 mg | single dose')
  })

  it('leaves a short row alone when rows are evenly spaced', () => {
    const md = pageToMarkdown([
      caption,
      cell('Hazard ratio (95% CI):', 36, 640),
      cell('0.39', 200, 640),
      cell('0.56', 320, 640),
      cell('Deaths', 36, 627.5),
      cell('8', 200, 627.5),
    ])
    expect(md).toContain('Hazard ratio (95% CI): | 0.39 | 0.56\nDeaths | 8')
  })
})

describe('pageToMarkdownWithMap', () => {
  const lookup = (items: TextItem[], word: string) => {
    const { markdown, spans } = pageToMarkdownWithMap(items)
    const at = markdown.indexOf(word)
    return spans.find((s) => s.start <= at && at < s.end)!
  }

  it('gives the same markdown as pageToMarkdown', () => {
    const items = [item('Methods', 50, 730, 16), ...body, item('• Ceftriaxone 500 mg', 50, 650)]
    expect(pageToMarkdownWithMap(items).markdown).toBe(pageToMarkdown(items))
  })

  it('has nothing for an empty page', () => {
    expect(pageToMarkdownWithMap([])).toEqual({ markdown: '', spans: [] })
  })

  it('maps a word to its own item, on its own line', () => {
    const span = lookup(body, 'mortality')
    // baseline 688 at 10pt: the box hangs a little below it
    expect(span.y).toBeCloseTo(685.5, 5)
    expect(span.h).toBeCloseTo(11, 5)
    // somewhere inside the second item, past the words before it
    expect(span.x).toBeGreaterThan(50 + 100)
    expect(span.x + span.w).toBeLessThan(50 + body[1].width)
  })

  it('covers a whole item with its words', () => {
    const { spans } = pageToMarkdownWithMap([body[0]])
    expect(spans[0].x).toBe(50)
    const last = spans.at(-1)!
    expect(last.x + last.w).toBeCloseTo(50 + body[0].width, 5)
  })

  it('tells two copies of the same sentence apart', () => {
    const { markdown, spans } = pageToMarkdownWithMap([
      item('The dose is 500 mg.', 50, 700),
      item('The dose is 500 mg.', 50, 600),
    ])
    const second = markdown.lastIndexOf('500')
    expect(second).toBeGreaterThan(markdown.indexOf('500'))
    expect(spans.find((s) => s.start === markdown.indexOf('500'))!.y).toBeCloseTo(697.5, 5)
    expect(spans.find((s) => s.start === second)!.y).toBeCloseTo(597.5, 5)
  })

  it('maps both halves of a word rejoined across lines', () => {
    const { markdown, spans } = pageToMarkdownWithMap([
      item('a cause of pelvic inflamma-', 50, 700),
      item('tory disease and infertility', 50, 688),
    ])
    const at = markdown.indexOf('inflammatory')
    const halves = spans.filter((s) => s.start < at + 12 && s.end > at)
    expect(halves.map((s) => s.y)).toEqual([697.5, 685.5])
    expect(halves[1].start).toBe(at + 'inflamma'.length)
  })

  it('skips the characters markdown added', () => {
    const { markdown, spans } = pageToMarkdownWithMap([item('Methods', 50, 730, 16), ...body, item('• Ceftriaxone 500 mg', 50, 650)])
    expect(markdown.startsWith('# Methods')).toBe(true)
    expect(spans[0].start).toBe(2)
    expect(lookup([item('• Ceftriaxone 500 mg', 50, 650)], 'Ceftriaxone').start).toBe(2)
    for (const s of spans) expect(markdown.slice(s.start, s.end)).toMatch(/^\S+$/)
  })

  it('maps the right-hand column to the right of the page', () => {
    const left = column(Array.from({ length: 8 }, (_, i) => `Left column line number ${i} of the text.`), 40, 700)
    const right = column(Array.from({ length: 8 }, (_, i) => `Right column line number ${i} of the text.`), 320, 700)
    const span = lookup([...left, ...right], 'Right column line number 3')
    expect(span.x).toBe(320)
    expect(span.y).toBeCloseTo(700 - 36 - 2.5, 5)
  })
})

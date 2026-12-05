import { describe, expect, it } from 'vitest'
import { chunkPages } from '@/lib/chunk'
import { highlightFor, pickSentences, rectsFor, splitSentences } from '@/lib/highlight'
import { pageToMarkdownWithMap } from '@/lib/pdf/markdown'
import type { Sentence, Span, TextItem } from '@/lib/types'
import { sentenceProblem } from '@/scripts/coverage-util'

const split = (text: string) => splitSentences(text).map(([a, b]) => text.slice(a, b))

describe('splitSentences', () => {
  it('splits plain sentences', () => {
    expect(split('Patients were enrolled. They were followed for 28 days! Was it enough? Yes.')).toEqual([
      'Patients were enrolled.',
      'They were followed for 28 days!',
      'Was it enough?',
      'Yes.',
    ])
  })

  it('does not split on clinical abbreviations', () => {
    expect(
      split(
        'CDC recommends 500 mg (e.g. ceftriaxone) vs. 250 mg before. See Fig. 2 and Smith et al. for details, i.e. the regimen in No. 5 of the list. Done.',
      ),
    ).toEqual([
      'CDC recommends 500 mg (e.g. ceftriaxone) vs. 250 mg before.',
      'See Fig. 2 and Smith et al. for details, i.e. the regimen in No. 5 of the list.',
      'Done.',
    ])
  })

  it('keeps decimals and confidence intervals whole', () => {
    expect(split('The hazard ratio was 0.39 (95% CI, 0.16-0.99). P = 0.049 overall.')).toEqual([
      'The hazard ratio was 0.39 (95% CI, 0.16-0.99).',
      'P = 0.049 overall.',
    ])
  })

  it('does not split after initials', () => {
    expect(split('St. Cyr S. Barbee wrote the U.S. report. A. Jones reviewed it.')).toEqual([
      'St. Cyr S. Barbee wrote the U.S. report.',
      'A. Jones reviewed it.',
    ])
  })

  it('still ends a sentence on a single capital that is a word', () => {
    expect(split('Patients received vitamin D. The dose was 400,000 IU.')).toEqual([
      'Patients received vitamin D.',
      'The dose was 400,000 IU.',
    ])
  })

  it('treats table rows, list items and headings as one sentence each', () => {
    const text = '## Results\n\nOutcome | Fig. 1 | P value\nMortality. Day 14 | 8 (6) | 0.049\n\n1. Screen all patients. Then treat.\n- Retest at 3 months'
    expect(split(text)).toEqual([
      '## Results',
      'Outcome | Fig. 1 | P value',
      'Mortality. Day 14 | 8 (6) | 0.049',
      '1. Screen all patients.',
      'Then treat.',
      '- Retest at 3 months',
    ])
  })

  it('returns nothing for blank text', () => {
    expect(splitSentences(' \n\n ')).toEqual([])
  })
})

describe('rectsFor', () => {
  // "aaaa bbbb" on one line, "cccc" on the next
  const spans: Span[] = [
    { start: 0, end: 4, x: 0.1, y: 0.2, w: 0.04, h: 0.01 },
    { start: 5, end: 9, x: 0.15, y: 0.2, w: 0.04, h: 0.01 },
    { start: 10, end: 14, x: 0.1, y: 0.22, w: 0.04, h: 0.01 },
  ]

  it('merges words on a line into one box and starts another for the next line', () => {
    expect(rectsFor(spans, [[0, 14]])).toEqual([
      { x: 0.097, y: 0.2, w: 0.096, h: 0.01 },
      { x: 0.097, y: 0.22, w: 0.046, h: 0.01 },
    ])
  })

  it('only covers the range asked for', () => {
    expect(rectsFor(spans, [[5, 9]])).toEqual([{ x: 0.147, y: 0.2, w: 0.046, h: 0.01 }])
    // half a word
    expect(rectsFor(spans, [[7, 9]])[0].x).toBeCloseTo(0.17 - 0.003, 4)
    expect(rectsFor(spans, [[20, 30]])).toEqual([])
  })

  it('keeps boxes on the page', () => {
    const [r] = rectsFor([{ start: 0, end: 4, x: 0.001, y: 0.995, w: 0.999, h: 0.01 }], [[0, 4]])
    expect(r.x).toBe(0)
    expect(r.x + r.w).toBeLessThanOrEqual(1)
    expect(r.y + r.h).toBeLessThanOrEqual(1)
  })
})

const plain = (...texts: string[]): Sentence[] =>
  texts.map((text, i) => ({ text, rects: [{ x: 0.1, y: 0.1 * (i + 1), w: 0.5, h: 0.02 }] }))

describe('pickSentences', () => {
  const regimen = plain(
    'Before 2010, CDC recommended a single 250 mg IM dose of ceftriaxone with azithromycin.',
    'For treatment of uncomplicated urogenital, rectal, or pharyngeal gonorrhea, CDC recommends a single 500 mg IM dose of ceftriaxone (Box).',
    'For persons weighing ≥150 kg (300 lbs), a single 1 g IM dose of ceftriaxone should be administered.',
    'If chlamydial infection has not been excluded, doxycycline 100 mg orally twice a day for 7 days is recommended.',
  )

  it('picks the sentence whose figures match the claim', () => {
    expect(pickSentences('The recommended treatment is a single 500 mg IM dose of ceftriaxone [1].', regimen)).toEqual({
      indexes: [1],
      confidence: 'high',
    })
    expect(pickSentences('People weighing 150 kg or more should get 1 g of ceftriaxone [2].', regimen).indexes).toEqual([2])
    expect(pickSentences('Doxycycline 100 mg twice daily for 7 days covers chlamydia [1][3].', regimen).indexes).toEqual([3])
  })

  it('does not count citation markers as figures', () => {
    const sentences = plain('In all, 7 patients left the trial early.', 'Vitamin D was given as a single oral dose.')
    expect(pickSentences('The vitamin was given as one oral dose [7].', sentences).indexes).toEqual([1])
  })

  it('takes two neighbours when the figures are split across them', () => {
    const sentences = plain(
      'A total of 254 participants were included.',
      'Overall, 8 (6%) of 127 patients allocated to high-dose cholecalciferol died within 14 days.',
      'In the standard-dose group, 14 (11%) of 127 patients died.',
      'Adverse events were similar in both groups.',
    )
    expect(
      pickSentences('14-day mortality was 6% in the high-dose group and 11% in the standard-dose group [1].', sentences),
    ).toEqual({ indexes: [1, 2], confidence: 'high' })
  })

  it('stays with one sentence when it has every figure', () => {
    const sentences = plain(
      'Mortality at 14 days was 6% with high-dose and 11% with standard-dose vitamin D.',
      'The standard-dose group received 50,000 IU.',
    )
    expect(pickSentences('14-day mortality was 6% versus 11% [1].', sentences).indexes).toEqual([0])
  })

  it('matches a table row on its numbers', () => {
    const rows = plain(
      'Female sex | 148 (58) | 66 (52) | 82 (65)',
      'Living at home | 131 (52) | 64 (50) | 67 (53)',
      'Hypertension | 177 (70) | 86 (68) | 91 (72)',
    )
    expect(pickSentences('131 participants (52%) were living at home [4].', rows).indexes).toEqual([1])
  })

  it('reads 400,000 and 400000 as the same figure', () => {
    const sentences = plain('The trial enrolled older adults.', 'They received 400,000 IU of cholecalciferol.')
    expect(pickSentences('The high dose was 400000 IU.', sentences).indexes).toEqual([1])
  })

  // cdc page 4 does exactly this: the same line under two regimens, in one chunk
  const twice = plain(
    'Regimen for uncomplicated gonococcal infections of the cervix, urethra, or rectum: Ceftriaxone 500 mg IM as a single dose.',
    '- For persons weighing ≥150 kg (300 lb), 1 g of IM ceftriaxone should be administered.',
    'Recommended regimen for uncomplicated gonococcal infections of the pharynx: Ceftriaxone 500 mg IM as a single dose.',
    '- For persons weighing ≥150 kg (300 lb), 1 g of IM ceftriaxone should be administered.',
  )

  it('tells two copies in one chunk apart by what leads up to them', () => {
    expect(pickSentences('For pharyngeal gonorrhea, persons weighing ≥150 kg should get 1 g of IM ceftriaxone [1].', twice).indexes).toEqual([3])
    expect(pickSentences('For infections of the cervix or rectum, persons weighing ≥150 kg get 1 g of IM ceftriaxone [1].', twice).indexes).toEqual([1])
  })

  it('marks every copy when nothing tells them apart, not just the first', () => {
    expect(pickSentences('Persons weighing ≥150 kg should get 1 g of IM ceftriaxone [1].', twice)).toEqual({
      indexes: [1, 3],
      confidence: 'high',
    })
  })

  it('says low when the chunk does not really support the claim', () => {
    const picked = pickSentences('Azithromycin 2 g is the preferred treatment for syphilis in pregnancy.', regimen)
    expect(picked.confidence).toBe('low')
    expect(pickSentences('Completely unrelated words here.', regimen)).toEqual({ indexes: [], confidence: 'low' })
    expect(pickSentences('', regimen)).toEqual({ indexes: [], confidence: 'low' })
    expect(pickSentences('500 mg', [])).toEqual({ indexes: [], confidence: 'low' })
  })

  it('is not sure about a row that only shares a number with the claim', () => {
    const rows = plain(
      'Primary outcome: 14-day overall mortality | 8/127 (6) | 14/127 (11) | 0.57 (0.25 to 1.32) 0.19',
      'Secondary outcome: 28-day overall mortality | 19/126 (15) | 21/126 (17) | 0.91 (0.51 to 1.60) 0.73',
      'Adverse events were similar in both groups.',
    )
    expect(pickSentences('The number needed to treat for one person to benefit was 21 [1].', rows).confidence).toBe('low')
    // a bare figure is still fine when that's all the claim is
    expect(pickSentences('21/126 (17)', rows)).toEqual({ indexes: [1], confidence: 'high' })
  })
})

describe('highlightFor', () => {
  const sentences = plain('The dose is 500 mg once.', 'Retest after 3 months.')

  it('returns the picked sentence and only its boxes', () => {
    expect(highlightFor('A single 500 mg dose is given [1].', sentences)).toEqual({
      rects: sentences[0].rects,
      sentence: 'The dose is 500 mg once.',
      confidence: 'high',
      fallback: false,
    })
  })

  it('falls back to the whole passage when unsure', () => {
    const h = highlightFor('Nothing to do with it.', sentences)
    expect(h.fallback).toBe(true)
    expect(h.confidence).toBe('low')
    expect(h.rects).toEqual([...sentences[0].rects, ...sentences[1].rects])
  })

  it('marks only the closest sentence when it is not sure of it', () => {
    const h = highlightFor('Patients should come back for a retest.', sentences)
    expect(h).toEqual({ rects: sentences[1].rects, sentence: 'Retest after 3 months.', confidence: 'low', fallback: false })
  })

  it('leaves running heads and footers out of a whole-passage highlight', () => {
    const at = (text: string, y: number): Sentence => ({ text, rects: [{ x: 0.1, y, w: 0.5, h: 0.012 }] })
    const page = [at('PLOS MEDICINE | Vitamin D and COVID-19', 0.047), at('The dose is 500 mg once.', 0.3), at('PLOS Medicine | https://doi.org/x', 0.946)]
    const h = highlightFor('Nothing to do with it.', page)
    expect(h.fallback).toBe(true)
    expect(h.rects).toEqual(page[1].rects)
    // unless that is all there is
    expect(highlightFor('Nothing to do with it.', [page[0]]).rects).toEqual(page[0].rects)
  })

  it('falls back when the sentence was read off an image and has no boxes', () => {
    const withOcr = [...sentences, { text: 'Figure 2. Survival at day 28 was 85%.', rects: [] }]
    const h = highlightFor('Survival at day 28 was 85% [2].', withOcr)
    expect(h).toMatchObject({ sentence: 'Figure 2. Survival at day 28 was 85%.', confidence: 'high', fallback: true })
    expect(h.rects).toHaveLength(2)
  })

  it('names a sentence once even when both of its copies are marked', () => {
    const copies = plain('Give 1 g of ceftriaxone.', 'Unrelated line about surveillance.', 'Give 1 g of ceftriaxone.')
    const h = highlightFor('1 g of ceftriaxone is given.', copies)
    expect(h.sentence).toBe('Give 1 g of ceftriaxone.')
    expect(h.rects).toEqual([...copies[0].rects, ...copies[2].rects])
  })

  it('has nothing to draw for a document indexed before positions were saved', () => {
    expect(highlightFor('The dose is 500 mg.', null)).toEqual({ rects: [], sentence: '', confidence: 'low', fallback: true })
  })
})

// the whole point: a sentence that appears twice is highlighted where it was cited, not where it first occurs
describe('a sentence that occurs twice on a page', () => {
  const W = 612
  const H = 792
  const line = (str: string, y: number): TextItem => ({ str, x: 50, y, width: str.length * 4.5, fontSize: 9 })
  const repeated = 'For persons weighing 150 kg or more, 1 g of ceftriaxone should be administered.'
  const filler = (tag: string, y: number) =>
    Array.from({ length: 28 }, (_, i) =>
      line(`Filler line ${tag}${i} talks about surveillance of resistance in isolates and nothing about dosing.`, y - i * 11),
    )
  // top of the page, then enough text to push the second copy into another chunk
  const items = [line(repeated, 760), ...filler('a', 740), line(repeated, 420), ...filler('b', 400)]

  const { markdown, spans } = pageToMarkdownWithMap(items)
  const pageSpans: Span[] = spans.map((s) => ({ ...s, x: s.x / W, w: s.w / W, y: (H - s.y - s.h) / H, h: s.h / H }))
  const chunks = chunkPages([{ page: 1, markdown, spans: pageSpans }])
  const withCopy = chunks.filter((c) => c.sentences.some((s) => s.text === repeated))
  const claim = 'People weighing 150 kg or more should get 1 g of ceftriaxone [2].'

  it('lands in two different chunks', () => {
    expect(markdown.split(repeated)).toHaveLength(3)
    expect(withCopy).toHaveLength(2)
  })

  it("highlights each chunk's own copy", () => {
    const [a, b] = withCopy.map((c) => highlightFor(claim, c.sentences))
    for (const h of [a, b]) expect(h).toMatchObject({ sentence: repeated, confidence: 'high', fallback: false })
    expect(a.rects).toHaveLength(1)
    expect(b.rects).toHaveLength(1)
    // same words, same x, but each at its own height: baselines 760 and 420
    expect(a.rects[0].y).toBeCloseTo((H - 760 - 0.85 * 9) / H, 3)
    expect(b.rects[0].y).toBeCloseTo((H - 420 - 0.85 * 9) / H, 3)
    expect(b.rects[0].x).toBeCloseTo(a.rects[0].x, 4)
    expect(b.rects).not.toEqual(a.rects)
  })
})

describe('sentenceProblem (coverage check)', () => {
  const ok = plain('The dose is 500 mg.')

  it('passes sentences with boxes on the page', () => {
    expect(sentenceProblem(ok, 'The dose is 500 mg.')).toBeNull()
  })

  it('flags chunks saved without positions', () => {
    expect(sentenceProblem(null, 'x')).toMatch(/no sentences/)
    expect(sentenceProblem([], 'x')).toMatch(/no sentences/)
    expect(sentenceProblem([{ text: 'x', rects: [] }], 'x')).toMatch(/without a box/)
  })

  it('flags a box that leaves the page', () => {
    expect(sentenceProblem([{ text: 'x', rects: [{ x: 0.9, y: 0.1, w: 0.2, h: 0.01 }] }], 'x')).toMatch(/outside/)
    expect(sentenceProblem([{ text: 'x', rects: [{ x: 0.1, y: -0.1, w: 0.2, h: 0.01 }] }], 'x')).toMatch(/outside/)
  })

  it('lets text read off an image go without boxes', () => {
    const content = 'The dose is 500 mg.\n\nImage text (OCR):\nFigure 1'
    expect(sentenceProblem([...ok, { text: 'Image text (OCR):', rects: [] }, { text: 'Figure 1', rects: [] }], content)).toBeNull()
  })
})

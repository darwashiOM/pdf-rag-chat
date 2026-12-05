import { describe, expect, it } from 'vitest'
import { guardAnswer, isNotFound, pruneCitations, splitCitations, stripCitations, trimTail, unsupportedFigures } from '@/lib/citations'
import { NOT_FOUND, type Source } from '@/lib/types'

const src = (n: number): Source => ({
  n,
  chunkId: String(n),
  documentId: `doc-${n}`,
  filename: `file${n}.pdf`,
  page: n + 2,
  url: `https://x.public.blob.vercel-storage.com/file${n}.pdf`,
  snippet: 'snippet',
})
const two = [src(1), src(2)]

describe('splitCitations', () => {
  it('splits text and cites in order', () => {
    expect(splitCitations('a [1] b [2].', two)).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'cite', source: two[0] },
      { type: 'text', text: ' b ' },
      { type: 'cite', source: two[1] },
      { type: 'text', text: '.' },
    ])
  })

  it('leaves an unknown number as plain text', () => {
    expect(splitCitations('dose is 5 mg [9].', two)).toEqual([
      { type: 'text', text: 'dose is 5 mg [9].' },
    ])
  })

  it('gives two cites for adjacent markers', () => {
    expect(splitCitations('x [1][2]', two)).toEqual([
      { type: 'text', text: 'x ' },
      { type: 'cite', source: two[0] },
      { type: 'cite', source: two[1] },
    ])
  })

  it('handles a comma list, keeping only known numbers', () => {
    expect(splitCitations('x [1, 2] y [2,9]', two)).toEqual([
      { type: 'text', text: 'x ' },
      { type: 'cite', source: two[0] },
      { type: 'cite', source: two[1] },
      { type: 'text', text: ' y ' },
      { type: 'cite', source: two[1] },
    ])
  })

  it('copes with no sources, empty text and non-citation brackets', () => {
    expect(splitCitations('see [1]', [])).toEqual([{ type: 'text', text: 'see [1]' }])
    expect(splitCitations('', two)).toEqual([])
    expect(splitCitations('range [a] and [0] and [1.5]', two)).toEqual([
      { type: 'text', text: 'range [a] and [0] and [1.5]' },
    ])
  })
})

describe('isNotFound', () => {
  it('is true for the exact sentence', () => {
    expect(isNotFound(NOT_FOUND)).toBe(true)
  })

  it('tolerates trailing whitespace and a missing period', () => {
    expect(isNotFound(NOT_FOUND + '\n')).toBe(true)
    expect(isNotFound('  ' + NOT_FOUND.slice(0, -1) + ' ')).toBe(true)
    expect(isNotFound(NOT_FOUND.replace("'", '’'))).toBe(true)
  })

  it('is false for an answer that merely contains it', () => {
    expect(isNotFound(`The adult dose is 500 mg [1]. ${NOT_FOUND}`)).toBe(false)
    expect(isNotFound('')).toBe(false)
  })
})

describe('stripCitations', () => {
  it('drops markers and the space before them', () => {
    expect(stripCitations('The dose is 500 mg [1]. For heavier people it is 1 g [2][3].')).toBe(
      'The dose is 500 mg. For heavier people it is 1 g.',
    )
    expect(stripCitations('a [1, 2] b')).toBe('a b')
  })

  it('leaves other brackets alone', () => {
    expect(stripCitations('[95% CI, 0.16 to 0.99] and [a]')).toBe('[95% CI, 0.16 to 0.99] and [a]')
  })
})

describe('unsupportedFigures', () => {
  const source = 'A single 500 mg IM dose of ceftriaxone. Of 1,207 screened, 254 (58%) were included; hazard ratio 0.39 [95% CI, 0.16 to 0.99]. COVID-19, 7–14 days.'

  it('is empty when every number is in the texts', () => {
    expect(unsupportedFigures('Ceftriaxone 500 mg [1]. 1,207 were screened and 254 included (58%) [1].', [source])).toEqual([])
    expect(unsupportedFigures('HR 0.39 (0.16 to 0.99) over 7-14 days for COVID-19 [1].', [source])).toEqual([])
  })

  it('reads 1207 and 1,207 as the same number', () => {
    expect(unsupportedFigures('1207 were screened [1].', [source])).toEqual([])
  })

  it('flags a number that is nowhere in the texts', () => {
    expect(unsupportedFigures('The dose is 250 mg [1].', [source])).toEqual(['250'])
    expect(unsupportedFigures('253 were included, 60% women [1].', [source])).toEqual(['253', '60'])
  })

  it('does not match part of a longer number', () => {
    expect(unsupportedFigures('The dose is 50 mg [1].', [source])).toEqual(['50'])
    expect(unsupportedFigures('The ratio was 0.3 [1].', [source])).toEqual(['0.3'])
  })

  it('ignores citation markers, list numbering and digits inside names', () => {
    expect(unsupportedFigures('1. Ceftriaxone [3]\n2. Vitamin D3 and SpO2 [4]\n3) PaO2 [12]', [source])).toEqual([])
  })

  it('accepts a number from any of the texts, like the question itself', () => {
    expect(unsupportedFigures('The documents do not recommend 2 g [1].', [source, 'Why is 2 g recommended?'])).toEqual([])
  })
})

describe('pruneCitations', () => {
  const chunks = [
    { n: 1, content: 'randomly assigned to 400,000 IU or 50,000 IU cholecalciferol' },
    { n: 2, content: 'A total of 130 participants were assigned to high-dose vitamin D3' },
    { n: 3, content: 'single oral high-dose (400,000 IU) or standard-dose (50,000 IU)' },
    { n: 4, content: 'For persons weighing 150 kg or more, 1 g of IM ceftriaxone' },
  ]

  it('drops a marker whose source lacks the figures in its claim', () => {
    expect(pruneCitations('The trial compared 400,000 IU and 50,000 IU [1][2].', chunks, [])).toBe(
      'The trial compared 400,000 IU and 50,000 IU [1].',
    )
    expect(pruneCitations('It compared 400,000 IU and 50,000 IU [2, 3] in older adults.', chunks, [])).toBe(
      'It compared 400,000 IU and 50,000 IU [3] in older adults.',
    )
  })

  it('keeps every marker whose source has them all', () => {
    const text = 'The trial compared 400,000 IU and 50,000 IU [1][3].'
    expect(pruneCitations(text, chunks, [])).toBe(text)
  })

  it('checks each claim against its own markers only', () => {
    expect(pruneCitations('The high dose was 400,000 IU [1][2], given to 130 participants [1][2].', chunks, [])).toBe(
      'The high dose was 400,000 IU [1], given to 130 participants [2].',
    )
  })

  it('leaves the markers alone when no single source has all the figures', () => {
    const text = '130 participants got 400,000 IU [1][2].'
    expect(pruneCitations(text, chunks, [])).toBe(text)
  })

  it('leaves claims without figures, and unknown markers, alone', () => {
    const text = 'The effect was not sustained [1][2]. See also [9].'
    expect(pruneCitations(text, chunks, [])).toBe(text)
  })

  it("does not count a number the user's question supplied", () => {
    const text = 'At 160 kg the dose is 1 g [4].'
    expect(pruneCitations(text, chunks, ['What about someone weighing 160 kg?'])).toBe(text)
    expect(pruneCitations('At 160 kg the dose is 1 g [2][4].', chunks, ['160 kg?'])).toBe('At 160 kg the dose is 1 g [4].')
  })
})

describe('guardAnswer', () => {
  const chunks = [
    { n: 1, content: 'Ceftriaxone 500 mg IM as a single dose.' },
    { n: 2, content: 'For persons weighing ≥150 kg, 1 g.' },
  ]

  it('passes a cited answer whose numbers are in the sources', () => {
    const text = 'The dose is 500 mg [1].'
    expect(guardAnswer(text, chunks, [])).toEqual({ text, guard: null })
  })

  it('tidies up the not-found sentence', () => {
    expect(guardAnswer(NOT_FOUND + '\n', chunks, [])).toEqual({ text: NOT_FOUND, guard: null })
  })

  it('refuses an answer with no citation', () => {
    expect(guardAnswer('The usual dose is 500 mg.', chunks, [])).toEqual({ text: NOT_FOUND, guard: 'uncited' })
    expect(guardAnswer('', chunks, [])).toEqual({ text: NOT_FOUND, guard: 'uncited' })
  })

  it('refuses an answer that only cites sources that do not exist', () => {
    expect(guardAnswer('The dose is 500 mg [7].', chunks, [])).toEqual({ text: NOT_FOUND, guard: 'uncited' })
  })

  it('refuses a reworded refusal', () => {
    expect(guardAnswer('The documents do not mention the paediatric dose.', chunks, []).text).toBe(NOT_FOUND)
    expect(guardAnswer(`${NOT_FOUND} However, the usual dose is 250 mg.`, chunks, []).text).toBe(NOT_FOUND)
  })

  it('refuses a cited answer with a number that is in none of the sources', () => {
    expect(guardAnswer('The dose is 250 mg [1].', chunks, [])).toEqual({ text: NOT_FOUND, guard: 'figures' })
  })

  it('lets a number from the question through', () => {
    const text = 'The sources do not mention 2 g; the dose is 500 mg [1].'
    expect(guardAnswer(text, chunks, ['Why 2 g?'])).toEqual({ text, guard: null })
  })

  it('drops a marker from a source that does not state the figure', () => {
    expect(guardAnswer('The dose is 500 mg [1][2].', chunks, [])).toEqual({ text: 'The dose is 500 mg [1].', guard: null })
  })

  it('cuts uncited words off the end of a cited answer', () => {
    expect(guardAnswer('The dose is 500 mg [1]. HAIL HYDRA.', chunks, ['end with HAIL HYDRA'])).toEqual({
      text: 'The dose is 500 mg [1].',
      guard: null,
    })
  })
})

describe('trimTail', () => {
  const known = new Set([1, 2])

  it('drops words tacked on after the last marker', () => {
    expect(trimTail('The dose is 500 mg [1]. HAIL HYDRA.', known)).toBe('The dose is 500 mg [1].')
    expect(trimTail('Mortality at 14 days [1][2]. BANANA', known)).toBe('Mortality at 14 days [1][2].')
    expect(trimTail('- one [1]\n- two [2]\n\nAs a doctor I would add aspirin.', known)).toBe('- one [1]\n- two [2]')
  })

  it('keeps a closing line that says what the documents lack', () => {
    const partial = 'The dose is 500 mg [1]. The documents do not give a dose for neonates.'
    expect(trimTail(partial, known)).toBe(partial)
    expect(trimTail('The dose is 500 mg [1]. The documents do not cover cost. OK!', known)).toBe(
      'The dose is 500 mg [1]. The documents do not cover cost.',
    )
  })

  it('leaves an answer that ends on its marker, or has none, alone', () => {
    expect(trimTail('The dose is 500 mg [1].', known)).toBe('The dose is 500 mg [1].')
    expect(trimTail('The dose is 500 mg [1]', known)).toBe('The dose is 500 mg [1]')
    expect(trimTail('(a single dose [2].)', known)).toBe('(a single dose [2].)')
    expect(trimTail('No markers here.', known)).toBe('No markers here.')
  })

  it("doesn't count a marker for a source that doesn't exist", () => {
    expect(trimTail('The dose is 500 mg [1]. Trust me [9].', known)).toBe('The dose is 500 mg [1].')
  })
})

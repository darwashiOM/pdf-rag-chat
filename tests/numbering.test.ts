import { describe, expect, it } from 'vitest'
import { collapseAdjacent, numberCitations } from '@/components/chat/numbering'

const occ = (chunkId: string, claim: string, sentence?: string) => ({ chunkId, claim, sentence })

describe('numberCitations', () => {
  it('numbers one chunk cited five times with five sentences 1 to 5', () => {
    const { numbers, citations } = numberCitations([1, 2, 3, 4, 5].map((i) => occ('a', `claim ${i}`, `Sentence ${i}.`)))
    expect(numbers).toEqual([1, 2, 3, 4, 5])
    expect(citations.map((c) => c.sentence)).toEqual([1, 2, 3, 4, 5].map((i) => `Sentence ${i}.`))
  })

  it('gives the same sentence the same number, whatever the claim said', () => {
    const { numbers, citations } = numberCitations([
      occ('a', 'first wording', 'The dose is 500 mg.'),
      occ('a', 'other', 'Something else.'),
      occ('a', 'second wording', 'The dose  is 500 mg. '),
    ])
    expect(numbers).toEqual([1, 2, 1])
    expect(citations).toHaveLength(2)
    expect(citations[0]).toMatchObject({ n: 1, first: 0, claim: 'first wording' })
  })

  it('keeps the same sentence in two chunks apart, and interleaved chunks in first-use order', () => {
    const { numbers, citations } = numberCitations([
      occ('b', 'x', 'Same words.'),
      occ('a', 'y', 'Same words.'),
      occ('b', 'z', 'Same words.'),
      occ('a', 'w', 'Another.'),
      occ('a', 'y2', 'Same words.'),
    ])
    expect(numbers).toEqual([1, 2, 1, 3, 2])
    expect(citations.map((c) => c.chunkId)).toEqual(['b', 'a', 'a'])
  })

  it('numbers unresolved lookups by chunk and claim', () => {
    const { numbers, citations } = numberCitations([
      occ('a', 'one'),
      occ('a', 'two', ''),
      occ('a', 'one'),
      occ('b', 'one'),
    ])
    expect(numbers).toEqual([1, 2, 1, 3])
    expect(citations.map((c) => c.sentence)).toEqual(['', '', ''])
  })

  it('never merges an unresolved pill into a resolved one', () => {
    const { numbers } = numberCitations([occ('a', 'Same.', 'Same.'), occ('a', 'Same.')])
    expect(numbers).toEqual([1, 2])
  })

  it('merges after resolving, keeps first-use order and closes the gap', () => {
    const claims = ['c1', 'c2', 'c3', 'c4']
    const before = numberCitations(claims.map((c) => occ('a', c)))
    expect(before.numbers).toEqual([1, 2, 3, 4])

    const picked = ['S1.', 'S2.', 'S1.', 'S3.']
    const after = numberCitations(claims.map((c, i) => occ('a', c, picked[i])))
    expect(after.numbers).toEqual([1, 2, 1, 3])
    expect(after.citations.map((c) => [c.n, c.first, c.sentence])).toEqual([
      [1, 0, 'S1.'],
      [2, 1, 'S2.'],
      [3, 3, 'S3.'],
    ])
  })

  it('handles no citations', () => {
    expect(numberCitations([])).toEqual({ numbers: [], citations: [] })
  })
})

describe('collapseAdjacent', () => {
  it('drops a repeat of the number right before it and nothing else', () => {
    expect(collapseAdjacent([1, 1, 2, 1, 1, 1, 3])).toEqual([1, 2, 1, 3])
    expect(collapseAdjacent([1, 2])).toEqual([1, 2])
    expect(collapseAdjacent([])).toEqual([])
  })
})

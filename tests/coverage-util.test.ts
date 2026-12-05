import { describe, expect, it } from 'vitest'
import { contains, indexProblems, normalise, wordCoverage } from '../scripts/coverage-util'

describe('normalise', () => {
  it('lowercases, collapses whitespace and drops table pipes', () => {
    expect(normalise('Asthenia |  21 |\n22 ')).toBe('asthenia 21 22')
  })
})

describe('contains', () => {
  it('ignores case, line breaks and cell separators', () => {
    expect(contains('Hypercalcemia | 3 | 0\nAltered general', 'hypercalcemia 3 0')).toBe(true)
  })
  it('is false when the text is not there', () => {
    expect(contains('ceftriaxone 500 mg', 'ceftriaxone 250 mg')).toBe(false)
  })
  it('never matches an empty needle', () => {
    expect(contains('anything', '  ')).toBe(false)
  })
})

describe('wordCoverage', () => {
  it('is 1 when the chunks hold every word of the page', () => {
    expect(wordCoverage('one two three four', ['one two three', 'three four'])).toBe(1)
  })
  it('drops when part of the page is missing from the chunks', () => {
    expect(wordCoverage('one two three four', ['one two'])).toBe(0.5)
  })
  it('counts repeats, so one copy does not cover three', () => {
    expect(wordCoverage('mg mg mg dose', ['mg dose'])).toBe(0.5)
  })
  it('does not go over 1 because of overlap', () => {
    expect(wordCoverage('a b', ['a b', 'a b', 'b'])).toBe(1)
  })
  it('is 0 for a page with words and no chunks', () => {
    expect(wordCoverage('some text', [])).toBe(0)
  })
  it('is 1 for a page with no words', () => {
    expect(wordCoverage('  \n ', [])).toBe(1)
  })
})

describe('indexProblems', () => {
  it('is empty for 0..n-1 in any order', () => {
    expect(indexProblems([2, 0, 1])).toEqual([])
  })
  it('reports a gap', () => {
    expect(indexProblems([0, 1, 3])).toEqual(['missing 2'])
  })
  it('reports a duplicate and the hole it leaves', () => {
    expect(indexProblems([0, 1, 1])).toEqual(['duplicate 1', 'missing 2'])
  })
  it('reports a run that does not start at 0', () => {
    expect(indexProblems([1, 2])).toEqual(['missing 0'])
  })
})

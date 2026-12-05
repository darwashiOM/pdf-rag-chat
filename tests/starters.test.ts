import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STARTERS, freshStarters, storableProblem, type StoredStarter } from '@/lib/starters'
import { NOT_FOUND, type Source } from '@/lib/types'

const CDC = 'cdc-gonorrhea-treatment-2020.pdf'
const VIT = 'vitamin-d-covid-trial.pdf'

const source = (n: number, filename = CDC, documentId = 'doc-cdc'): Source => ({
  chunkId: String(n),
  n,
  documentId,
  filename,
  page: n,
  url: `https://blob.example/${filename}`,
  snippet: 'text',
})

describe('STARTERS', () => {
  it('has no repeated question, since the question is the storage key', () => {
    const questions = STARTERS.map((s) => s.question)
    expect(new Set(questions).size).toBe(questions.length)
  })
})

describe('storableProblem', () => {
  const sources = [source(1), source(2, VIT, 'doc-vit')]

  it('accepts an answer that cites its own sample', () => {
    expect(storableProblem(CDC, 'A single 500 mg dose [1].', sources)).toBeNull()
  })

  it('refuses the not-found sentence', () => {
    expect(storableProblem(CDC, NOT_FOUND, sources)).toMatch(/not-found/)
  })

  it('refuses an empty answer', () => {
    expect(storableProblem(CDC, '  ', sources)).toMatch(/empty/)
  })

  it('refuses an answer with no citation', () => {
    expect(storableProblem(CDC, 'A single 500 mg dose.', sources)).toMatch(/citation/)
  })

  it("refuses a citation number that isn't one of the sources", () => {
    expect(storableProblem(CDC, 'A single 500 mg dose [9].', sources)).toMatch(/citation/)
  })

  it('refuses an answer that only cites the other sample', () => {
    expect(storableProblem(CDC, 'A single 500 mg dose [2].', sources)).toMatch(CDC)
  })
})

describe('freshStarters', () => {
  const [first, second] = STARTERS
  const docs = [
    { id: 'doc-cdc', filename: CDC },
    { id: 'doc-vit', filename: VIT },
  ]
  const docIdFor = (file: string) => (file === CDC ? 'doc-cdc' : 'doc-vit')
  const stored = (question: string, file: string, documentId = docIdFor(file)): StoredStarter => ({
    question,
    answer: 'An answer [1].',
    sources: [source(1, file, documentId)],
  })

  it('returns stored answers in STARTERS order', () => {
    const rows = [stored(second.question, second.file), stored(first.question, first.file)]
    expect(freshStarters(rows, docs).map((s) => s.question)).toEqual([first.question, second.question])
  })

  it("drops a starter whose sample isn't ready", () => {
    const rows = [stored(first.question, first.file), stored(second.question, second.file)]
    const onlySecond = docs.filter((d) => d.filename === second.file)
    // the first one's sources still name a document id, but that sample is gone
    expect(freshStarters(rows, onlySecond).map((s) => s.question)).toEqual([second.question])
  })

  it('drops an answer whose sources point at a document from before a re-ingest', () => {
    const rows = [stored(first.question, first.file, 'doc-old')]
    expect(freshStarters(rows, docs)).toEqual([])
  })

  it('drops an answer if any one of its sources is stale', () => {
    const row = stored(first.question, first.file)
    row.sources.push(source(2, VIT, 'doc-old'))
    expect(freshStarters([row], docs)).toEqual([])
  })

  it('ignores stored rows for questions that are no longer starters', () => {
    expect(freshStarters([stored('An old starter?', CDC)], docs)).toEqual([])
  })

  it('drops rows whose sources are not a usable list', () => {
    const broken = { question: first.question, answer: 'x [1]', sources: [] as Source[] }
    const junk = { question: second.question, answer: 'x [1]', sources: 'nope' as unknown as Source[] }
    expect(freshStarters([broken, junk], docs)).toEqual([])
  })
})

const listStarterAnswers = vi.hoisted(() => vi.fn())
vi.mock('@/lib/starter-answers', () => ({ listStarterAnswers }))
vi.mock('@/lib/documents', () => ({ hiddenSampleIds: async () => [] }))
vi.mock('@/lib/session', () => ({ getSessionId: async () => 'session-1' }))
// outside a request there's nothing to wait for
vi.mock('next/server', () => ({ connection: async () => {} }))

import { GET } from '@/app/api/starters/route'

describe('GET /api/starters', () => {
  beforeEach(() => listStarterAnswers.mockReset())

  it('returns the stored starters, uncached because they depend on what this browser removed', async () => {
    const starters = [{ question: 'Q?', answer: 'A [1].', sources: [source(1)] }]
    listStarterAnswers.mockResolvedValueOnce(starters)
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ starters })
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  it('hides database errors behind a plain message and never caches them', async () => {
    listStarterAnswers.mockRejectedValueOnce(new Error('connection to 10.0.0.5 refused'))
    const res = await GET()
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toMatch(/10\.0\.0\.5/)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})

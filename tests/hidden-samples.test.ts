import { beforeEach, describe, expect, it, vi } from 'vitest'

const docs = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  hiddenSampleIds: vi.fn(),
  restoreSamples: vi.fn(),
}))
const listStarterAnswers = vi.hoisted(() => vi.fn())
vi.mock('@/lib/documents', () => docs)
vi.mock('@/lib/starter-answers', () => ({ listStarterAnswers }))
vi.mock('@/lib/session', () => ({ getSessionId: async () => 'session-1' }))
vi.mock('next/server', () => ({ connection: async () => {} }))

import { GET as list } from '@/app/api/documents/route'
import { POST as restore } from '@/app/api/documents/restore/route'
import { GET as starters } from '@/app/api/starters/route'

const sample = { id: 'doc-cdc', filename: 'cdc.pdf', sample: true }
const starter = (question: string, ...documentIds: string[]) => ({
  question,
  answer: 'An answer [1].',
  sources: documentIds.map((documentId, i) => ({ n: i + 1, documentId })),
})

beforeEach(() => {
  for (const fn of [...Object.values(docs), listStarterAnswers]) fn.mockReset()
})

describe('GET /api/documents', () => {
  it("lists this session's documents and says how many samples it removed", async () => {
    docs.listDocuments.mockResolvedValueOnce([sample])
    docs.hiddenSampleIds.mockResolvedValueOnce(['doc-vit'])
    const res = await list()
    expect(await res.json()).toEqual({ documents: [sample], hiddenSamples: 1 })
    expect(docs.listDocuments).toHaveBeenCalledWith('session-1')
    expect(docs.hiddenSampleIds).toHaveBeenCalledWith('session-1')
  })
})

describe('POST /api/documents/restore', () => {
  it("clears this session's removals before reading the list back", async () => {
    const order: string[] = []
    docs.restoreSamples.mockImplementationOnce(async () => void order.push('restore'))
    docs.listDocuments.mockImplementationOnce(async () => (order.push('list'), [sample]))
    const res = await restore()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ documents: [sample], hiddenSamples: 0 })
    expect(docs.restoreSamples).toHaveBeenCalledWith('session-1')
    expect(order).toEqual(['restore', 'list'])
  })

  it('hides database errors behind a plain message', async () => {
    docs.restoreSamples.mockRejectedValueOnce(new Error('connection to 10.0.0.5 refused'))
    const res = await restore()
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toMatch(/10\.0\.0\.5/)
  })
})

describe('GET /api/starters', () => {
  it('drops answers that cite a sample this session removed, and is never shared-cached', async () => {
    listStarterAnswers.mockResolvedValueOnce([
      starter('cdc?', 'doc-cdc'),
      starter('vit?', 'doc-vit'),
      starter('both?', 'doc-vit', 'doc-cdc'),
    ])
    docs.hiddenSampleIds.mockResolvedValueOnce(['doc-cdc'])
    const res = await starters()
    const body = await res.json()
    expect(body.starters.map((s: { question: string }) => s.question)).toEqual(['vit?'])
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  it('returns every answer when nothing is removed', async () => {
    listStarterAnswers.mockResolvedValueOnce([starter('cdc?', 'doc-cdc'), starter('vit?', 'doc-vit')])
    docs.hiddenSampleIds.mockResolvedValueOnce([])
    expect((await (await starters()).json()).starters).toHaveLength(2)
  })
})

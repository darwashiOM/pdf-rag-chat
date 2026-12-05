import { beforeEach, describe, expect, it, vi } from 'vitest'

const sql = vi.hoisted(() => vi.fn())
vi.mock('@/lib/db', () => ({ sql }))
vi.mock('@/lib/session', () => ({ getSessionId: async () => 'session-1' }))

import { POST } from '@/app/api/highlight/route'

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/highlight', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

const sentences = [
  { text: 'The dose is 500 mg once.', rects: [{ x: 0.1, y: 0.2, w: 0.5, h: 0.02 }] },
  { text: 'Retest after 3 months.', rects: [{ x: 0.1, y: 0.3, w: 0.4, h: 0.02 }] },
]

async function rejected(res: Response, status = 400) {
  expect(res.status).toBe(status)
  expect(typeof (await res.json()).error).toBe('string')
}

describe('POST /api/highlight', () => {
  beforeEach(() => sql.mockReset())

  it('rejects bad bodies without touching the database', async () => {
    await rejected(await post('not json'))
    await rejected(await post({}))
    await rejected(await post({ chunkId: 12, claim: 'x' }))
    await rejected(await post({ chunkId: '12; drop table chunks', claim: 'x' }))
    await rejected(await post({ chunkId: '12' }))
    await rejected(await post({ chunkId: '12', claim: 'x'.repeat(1001) }))
    expect(sql).not.toHaveBeenCalled()
  })

  it('returns the supporting sentence and its boxes', async () => {
    sql.mockResolvedValueOnce([{ page: 4, sentences }])
    const res = await post({ chunkId: '12', claim: 'A single 500 mg dose is given [1].' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      page: 4,
      rects: sentences[0].rects,
      sentence: 'The dose is 500 mg once.',
      confidence: 'high',
      fallback: false,
    })
  })

  it('looks the chunk up inside the caller’s session only', async () => {
    sql.mockResolvedValueOnce([{ page: 4, sentences }])
    await post({ chunkId: '12', claim: 'x' })
    const [strings, ...values] = sql.mock.calls[0]
    expect(values).toEqual(['12', 'session-1'])
    expect(strings.join('?')).toMatch(/session_id is null or d\.session_id = \?/)
  })

  it("is a 404 for a chunk that isn't there or belongs to another session", async () => {
    sql.mockResolvedValueOnce([])
    const res = await post({ chunkId: '999', claim: 'x' })
    await rejected(res, 404)
  })

  it('falls back to the whole passage when no sentence clearly matches', async () => {
    sql.mockResolvedValueOnce([{ page: 2, sentences }])
    const body = await (await post({ chunkId: '12', claim: 'Something else entirely.' })).json()
    expect(body).toMatchObject({ page: 2, confidence: 'low', fallback: true })
    expect(body.rects).toHaveLength(2)
  })

  it('just gives the page for a document indexed before positions were saved', async () => {
    sql.mockResolvedValueOnce([{ page: 7, sentences: null }])
    const res = await post({ chunkId: '12', claim: 'The dose is 500 mg.' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ page: 7, rects: [], sentence: '', confidence: 'low', fallback: true })
  })

  it('hides database errors behind a plain message', async () => {
    sql.mockRejectedValueOnce(new Error('connection to 10.0.0.5 refused'))
    const res = await post({ chunkId: '12', claim: 'x' })
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toMatch(/10\.0\.0\.5/)
  })
})

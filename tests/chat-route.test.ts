import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NOT_FOUND } from '@/lib/types'

import type { Answer } from '@/lib/rag'

const refused: Answer = { text: NOT_FOUND, sources: [], raw: null, guard: null, context: null }
const answer = vi.hoisted(() => vi.fn())
vi.mock('@/lib/rag', () => ({ answer }))
vi.mock('@/lib/session', () => ({ getSessionId: async () => 'session-1' }))

import { POST } from '@/app/api/chat/route'

const msg = (role: 'user' | 'assistant', text: string, i = 0) => ({
  id: `m${i}`,
  role,
  parts: [{ type: 'text', text }],
})

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request('http://localhost/api/chat', {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

async function rejected(res: Response, status = 400) {
  expect(res.status).toBe(status)
  expect(typeof (await res.json()).error).toBe('string')
  expect(answer).not.toHaveBeenCalled()
}

describe('POST /api/chat', () => {
  beforeEach(() => {
    answer.mockReset().mockResolvedValue(refused)
  })

  it('rejects a body that is not json', async () => {
    await rejected(await post('not json'))
  })

  it('rejects missing, empty and malformed messages', async () => {
    await rejected(await post({}))
    await rejected(await post({ messages: [] }))
    await rejected(await post({ messages: [{ role: 'user' }] }))
  })

  it('rejects a blank question and a conversation that ends on an answer', async () => {
    await rejected(await post({ messages: [msg('user', '   ')] }))
    await rejected(await post({ messages: [msg('user', 'hi', 0), msg('assistant', 'hello', 1)] }))
  })

  it('rejects a question over the limit, wherever it is in the history', async () => {
    const long = 'word '.repeat(1000)
    await rejected(await post({ messages: [msg('user', long)] }))
    await rejected(await post({ messages: [msg('user', long, 0), msg('assistant', 'ok', 1), msg('user', 'and the dose?', 2)] }))
  })

  it('rejects an oversized body before parsing it', async () => {
    await rejected(await post({ messages: [msg('user', 'hi')] }, { 'content-length': '2000000' }), 413)
  })

  it('sends the conversation, answers included, and streams back what comes out', async () => {
    const source = { n: 1, chunkId: '1', documentId: 'd', filename: 'f.pdf', page: 3, url: 'https://x/f.pdf', snippet: 's' }
    answer.mockResolvedValue({ ...refused, text: 'It is 1 g [1].', sources: [source] })
    const turns = [msg('user', 'first?', 0), msg('assistant', 'The dose is 500 mg [1].', 1), msg('user', 'second?', 2)]
    const res = await post({ messages: turns })
    expect(res.status).toBe(200)
    const body = await res.text()
    expect(body).toContain('It is 1 g [1].')
    expect(body).toContain('"type":"data-sources"')
    expect(answer.mock.calls[0].slice(0, 2)).toEqual([
      [
        { role: 'user', text: 'first?' },
        { role: 'assistant', text: 'The dose is 500 mg [1].' },
        { role: 'user', text: 'second?' },
      ],
      'session-1',
    ])
  })

  it('sends no sources with a refusal', async () => {
    const body = await (await post({ messages: [msg('user', 'anything?')] })).text()
    expect(body).toContain(NOT_FOUND)
    expect(body).not.toContain('data-sources')
  })

  it('keeps only the last six questions and their answers', async () => {
    const messages = Array.from({ length: 8 }, (_, i) => [msg('user', `q${i}`, 2 * i), msg('assistant', `a${i}`, 2 * i + 1)])
      .flat()
      .slice(0, -1)
    await post({ messages })
    const sent = answer.mock.calls[0][0] as { text: string }[]
    expect(sent.map((t) => t.text)).toEqual(['q2', 'a2', 'q3', 'a3', 'q4', 'a4', 'q5', 'a5', 'q6', 'a6', 'q7'])
  })

  it('reports a failure as a readable message, not a stack', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    answer.mockRejectedValue(new Error('secret internals'))
    const body = await (await post({ messages: [msg('user', 'anything?')] })).text()
    expect(logged).toHaveBeenCalled()
    expect(body).toContain('Something went wrong while answering')
    expect(body).not.toContain('secret internals')
  })
})

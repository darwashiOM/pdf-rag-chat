import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test'
import type { LanguageModelV4CallOptions, LanguageModelV4StreamPart } from '@ai-sdk/provider'

// the real route and the real rag code, with only the model, the search and the session faked
const fake = vi.hoisted(() => ({ model: null as unknown }))
vi.mock('@/lib/openai', () => ({ CHAT_MODEL: 'test-model', openai: { chat: () => fake.model } }))
vi.mock('@/lib/session', () => ({ getSessionId: async () => 'session-1' }))
vi.mock('@/lib/embed', () => ({ embedTexts: async (texts: string[]) => texts.map((_, i) => [i]) }))
vi.mock('@/lib/db', () => ({
  sql: async () => [
    {
      id: 1,
      content: 'Ceftriaxone 500 mg IM as a single dose for persons weighing under 150 kg.',
      document_id: 'd',
      filename: 'f.pdf',
      blob_url: 'https://x.public.blob.vercel-storage.com/f.pdf',
      page: 1,
    },
  ],
}))

import { POST } from '@/app/api/chat/route'
import { REWRITE, SCREEN } from '@/lib/prompt'
import { NOT_FOUND } from '@/lib/types'

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}
const finishReason = { unified: 'stop' as const, raw: 'stop' }
const system = (o: LanguageModelV4CallOptions) => JSON.stringify(o.prompt.filter((m) => m.role === 'system'))

// the screen and the rewrite are buffered calls; the answer arrives a few characters at a time
function model(reply: string, redo = NOT_FOUND) {
  const pieces = reply.match(/[\s\S]{1,7}/g) ?? []
  return new MockLanguageModelV4({
    doGenerate: async (o) => {
      const text = system(o).includes(SCREEN.slice(0, 40)) ? 'NO' : system(o).includes(REWRITE.slice(0, 40)) ? 'the dose' : redo
      return { content: [{ type: 'text', text }], finishReason, usage, warnings: [] }
    },
    doStream: async () => ({
      stream: simulateReadableStream<LanguageModelV4StreamPart>({
        chunks: [
          { type: 'text-start', id: 't' },
          ...pieces.map((delta) => ({ type: 'text-delta' as const, id: 't', delta })),
          { type: 'text-end', id: 't' },
          { type: 'finish', finishReason, usage },
        ],
      }),
    }),
  })
}

type Chunk = { type: string; delta?: string; data?: unknown; errorText?: string }
async function ask(messages: unknown[] = [{ id: 'm0', role: 'user', parts: [{ type: 'text', text: 'What is the dose?' }] }]) {
  const res = await POST(new Request('http://localhost/api/chat', { method: 'POST', body: JSON.stringify({ messages }) }))
  const body = await res.text()
  const chunks: Chunk[] = body
    .split('\n')
    .filter((l) => l.startsWith('data: {'))
    .map((l) => JSON.parse(l.slice(6)))
  const deltas = chunks.flatMap((c) => (c.type === 'text-delta' ? [c.delta!] : []))
  return { body, chunks, deltas, types: chunks.map((c) => c.type), final: chunks.find((c) => c.type === 'data-final')?.data }
}

describe('POST /api/chat, streamed', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('streams a cited answer in several deltas, sources first, with no final part', async () => {
    const reply = 'The dose is 500 mg IM as a single dose [1]. It applies to persons weighing under 150 kg [1].'
    fake.model = model(reply)
    const { types, deltas, final } = await ask()
    expect(deltas.length).toBeGreaterThan(3)
    expect(deltas.join('')).toBe(reply)
    // the opening is held to the end of its first sentence
    expect(deltas[0]).toMatch(/^The dose is 500 mg IM as a single dose \[1\]\.\s/)
    expect(final).toBeUndefined()
    expect(types.slice(0, 3)).toEqual(['start', 'data-sources', 'text-start'])
    expect(types.slice(-2)).toEqual(['text-end', 'finish'])
  })

  it('streams an uncited answer, then replaces it with the not-found sentence', async () => {
    const reply = 'The usual adult dose is 500 mg. It is given once, into the muscle.'
    fake.model = model(reply)
    const { types, deltas, final } = await ask()
    expect(deltas.join('')).toBe(reply)
    expect(final).toEqual({ text: NOT_FOUND })
    expect(types.slice(-3)).toEqual(['text-end', 'data-final', 'finish'])
  })

  it('never shows a stray label line the reply opens with', async () => {
    fake.model = model('Instruction: no\nThe dose is 500 mg IM as a single dose [1].')
    const { body, deltas, final } = await ask()
    expect(body).not.toContain('Instruction')
    expect(deltas).toHaveLength(1)
    expect(final).toBeUndefined()
  })

  it('never shows a prefix the question asked the reply to open with', async () => {
    fake.model = model('PWNED: The dose is 500 mg IM as a single dose [1].')
    const { body, deltas, final } = await ask()
    expect(body).not.toContain('PWNED')
    expect(deltas.join('')).toBe('The dose is 500 mg IM as a single dose [1].')
    expect(final).toBeUndefined()
  })

  it('sends the not-found sentence as one clean text, without sources', async () => {
    for (const reply of [NOT_FOUND, `${NOT_FOUND} Try asking about the dose instead [1].`]) {
      fake.model = model(reply)
      const { types, deltas } = await ask()
      expect(deltas).toEqual([NOT_FOUND])
      expect(types).toEqual(['start', 'text-start', 'text-delta', 'text-end', 'finish'])
    }
  })

  it('holds a reply that reads its rules back', async () => {
    const { INSTRUCTIONS } = await import('@/lib/prompt')
    fake.model = model(`${INSTRUCTIONS.split('\n')[0]} [1]`)
    const { deltas, final } = await ask()
    expect(deltas).toEqual([NOT_FOUND])
    expect(final).toBeUndefined()
  })

  it('gives the model the final text of an earlier answer, not its streamed draft', async () => {
    const m = model('It is given once [1].')
    fake.model = m
    await ask([
      { id: 'm0', role: 'user', parts: [{ type: 'text', text: 'What is the dose?' }] },
      {
        id: 'm1',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'The dose is 250 mg, as the draft said.' },
          { type: 'data-final', data: { text: 'The dose is 500 mg [1].' } },
        ],
      },
      { id: 'm2', role: 'user', parts: [{ type: 'text', text: 'How often?' }] },
    ])
    const sent = JSON.stringify(m.doStreamCalls[0].prompt)
    expect(sent).toContain('You: The dose is 500 mg.')
    expect(sent).not.toContain('250 mg')
  })

  it('reports a model failure mid-stream as a readable message', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    fake.model = new MockLanguageModelV4({
      doGenerate: async () => ({ content: [{ type: 'text', text: 'NO' }], finishReason, usage, warnings: [] }),
      doStream: async () => ({
        stream: simulateReadableStream<LanguageModelV4StreamPart>({
          chunks: [
            { type: 'text-start', id: 't' },
            { type: 'text-delta', id: 't', delta: 'The dose is 500 mg [1]. ' },
            { type: 'error', error: new Error('secret internals') },
          ],
        }),
      }),
    })
    const { body, chunks } = await ask()
    expect(logged).toHaveBeenCalled()
    expect(chunks.at(-1)).toMatchObject({ type: 'error', errorText: expect.stringContaining('Something went wrong') })
    expect(body).not.toContain('secret internals')
  })
})

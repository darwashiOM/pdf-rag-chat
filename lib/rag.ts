import { generateText } from 'ai'
import { guardAnswer, isNotFound, stripCitations, type Guard } from './citations'
import { CHAT_MODEL, openai } from './openai'
import { INSTRUCTIONS, buildQuery, buildSourcesBlock, buildUserMessage, type Turn } from './prompt'
import { retrieve } from './retrieve'
import { sanitizeQuestion } from './sanitize'
import { NOT_FOUND, type RetrievedChunk, type Source } from './types'

// chunks are the sources with their text, as the model saw it
export type Prepared = { sources: Source[]; chunks: RetrievedChunk[]; instructions: string; context: string }

// a paper's own reference markers, [3] or [4,5], look just like our citations.
// the model sees them as (3) so it can't copy one into an answer as a citation
const REFERENCE = /\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g

// an old answer only has to say what "that dose" was about
const MAX_EARLIER_ANSWER_CHARS = 1500

// null means there's nothing to answer from, so the caller can skip the model
export async function prepare(
  userTexts: string[],
  sessionId: string | null = null,
): Promise<Prepared | null> {
  const asked = userTexts.map(sanitizeQuestion)
  const withPrevious = buildQuery(asked)
  if (!withPrevious) return null

  // the latest question also goes in on its own: glued to the previous one, a change of
  // topic only finds the old topic
  const latest = buildQuery(asked.slice(-1))
  const queries = [...new Set([latest, withPrevious])].filter(Boolean)

  const found = await retrieve(queries, 8, sessionId)
  if (found.length === 0) return null

  const chunks = found.map((c) => ({ ...c, content: c.content.replace(REFERENCE, '($1)') }))
  const context = buildSourcesBlock(chunks)
  return {
    sources: chunks.map(({ n, chunkId, documentId, filename, page, url, snippet }) => ({
      chunkId,
      n,
      documentId,
      filename,
      page,
      url,
      snippet,
    })),
    chunks,
    instructions: `${INSTRUCTIONS}\n\nSources:\n\n${context}`,
    context,
  }
}

export type Answer = {
  text: string // what the user gets
  sources: Source[] // empty when the answer is the not-found sentence
  raw: string | null // what the model wrote, null when it wasn't called
  guard: Guard // why raw was thrown away, if it was
  retrieved: RetrievedChunk[] // everything the model was shown, whatever the answer
}

// one question in, one checked answer out. the chat route, the eval and the red-team run all
// come through here. turns are the conversation so far, ending on the question to answer
export async function answer(
  turns: Turn[],
  sessionId: string | null = null,
  abortSignal?: AbortSignal,
): Promise<Answer> {
  // every turn is cleaned, old ones too: they all end up in the prompt
  const clean = turns
    .map((t) =>
      t.role === 'user'
        ? { role: t.role, text: sanitizeQuestion(t.text) }
        : { role: t.role, text: sanitizeQuestion(stripCitations(t.text)).slice(0, MAX_EARLIER_ANSWER_CHARS) },
    )
    .filter((t) => t.text)
  const userTexts = clean.filter((t) => t.role === 'user').map((t) => t.text)
  const question = clean.at(-1)

  const prepared = question?.role === 'user' ? await prepare(userTexts, sessionId) : null
  if (!question || !prepared) return { text: NOT_FOUND, sources: [], raw: null, guard: null, retrieved: [] }

  // not streamed: the whole answer has to be checked before anyone sees a word of it.
  // answers are short, so the wait is a second or two
  const { text: raw } = await generateText({
    model: openai.chat(CHAT_MODEL),
    instructions: prepared.instructions,
    messages: [{ role: 'user', content: buildUserMessage(clean.slice(0, -1), question.text) }],
    temperature: 0,
    // cost guard, a normal answer is a fraction of this
    maxOutputTokens: 1500,
    abortSignal,
  })

  const { text, guard } = guardAnswer(raw, prepared.chunks, userTexts)
  if (guard) console.warn(`answer replaced with not-found (${guard}):`, raw.slice(0, 200))
  return {
    text,
    sources: isNotFound(text) ? [] : prepared.sources,
    raw,
    guard,
    retrieved: prepared.chunks,
  }
}

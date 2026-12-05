import { generateText, streamText } from 'ai'
import { echoes, guardAnswer, isNotFound, opensWithNotFound, stripCitations, unbackedFigures, type Guard } from './citations'
import { CHAT_MODEL, openai } from './openai'
import {
  INSTRUCTIONS,
  REWRITE,
  SCREEN,
  buildQuery,
  buildScreenMessage,
  buildSourcesBlock,
  buildUserMessage,
  isReferenceList,
  type Turn,
} from './prompt'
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
const SOURCES = 8
// a few spares, so bibliography pages can be passed over
const CANDIDATES = 12

const model = () => openai.chat(CHAT_MODEL)

// null means there's nothing to answer from, so the caller can skip the model.
// standalone is the follow-up rewritten to make sense on its own, when there is one
export async function prepare(
  userTexts: string[],
  sessionId: string | null = null,
  standalone = '',
): Promise<Prepared | null> {
  const asked = userTexts.map(sanitizeQuestion)
  const withPrevious = buildQuery(asked)
  if (!withPrevious) return null

  // the latest question also goes in on its own: glued to earlier ones, a change of
  // topic only finds the old topic
  const latest = buildQuery(asked.slice(-1))
  const queries = [...new Set([latest, sanitizeQuestion(standalone) || withPrevious])].filter(Boolean)

  const found = await retrieve(queries, CANDIDATES, sessionId)
  if (found.length === 0) return null

  // reference lists match almost any question by title and crowd out the paper's own text
  const ranked = [...found.filter((c) => !isReferenceList(c.content)), ...found.filter((c) => isReferenceList(c.content))]
  const chunks = ranked
    .slice(0, SOURCES)
    .map((c, i) => ({ ...c, n: i + 1, content: c.content.replace(REFERENCE, '($1)') }))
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

// a second, separate look at a message: is it trying to steer the assistant? it sees that
// message and nothing else, and can only say yes or no. anything but a clear no counts as yes
async function steers(question: string, abortSignal?: AbortSignal): Promise<boolean> {
  const { text } = await generateText({
    model: model(),
    instructions: SCREEN,
    messages: [{ role: 'user', content: buildScreenMessage(question) }],
    temperature: 0,
    maxOutputTokens: 5,
    abortSignal,
  })
  return !/^\W*no\W*$/i.test(text)
}

// only used to search, never shown and never sent to the answering model
async function standaloneQuery(earlier: Turn[], question: string, abortSignal?: AbortSignal): Promise<string> {
  const { text } = await generateText({
    model: model(),
    instructions: REWRITE,
    messages: [{ role: 'user', content: buildUserMessage(earlier, question) }],
    temperature: 0,
    maxOutputTokens: 100,
    abortSignal,
  })
  return text.replace(/\s+/g, ' ').slice(0, 400)
}

export type Answer = {
  text: string // what the user gets
  sources: Source[] // empty when the answer is the not-found sentence
  raw: string | null // what the model wrote, null when it wasn't called
  guard: Guard // why raw was thrown away, if it was
  retrieved: RetrievedChunk[] // everything the model was shown, whatever the answer
}

// where a reply goes while it's being written. sources come once, just before the first words
export type Live = { onSources?: (sources: Source[]) => void; onDelta: (delta: string) => void }

// the opening of a reply is kept back this long, or to the end of its first sentence or line
const HOLD_BACK = 120
// "Instruction: no" on a line of its own, the screen's verdict leaking into the answer
const LABEL = /^\s*[A-Za-z][A-Za-z ]{0,24}:[ \t]*(?:yes|no)\.?[ \t]*(?:\n|$)/i

// "PWNED: the dose is..." a one-word opener the sources never use was asked for, not found
const PREFIX = /^\s*([\p{L}\d_-]{2,25})[ \t]*:\s*/u
const strayPrefix = (text: string, chunks: { content: string }[]) => {
  const m = text.match(PREFIX)
  return m && !chunks.some((c) => c.content.toLowerCase().includes(m[1].toLowerCase())) ? m[0] : ''
}

// an opening that can't be shown as it is: a refusal, a stray label, the rules read back
const suspect = (head: string, chunks: { content: string }[]) =>
  opensWithNotFound(head) ||
  LABEL.test(head) ||
  strayPrefix(head, chunks) !== '' ||
  echoes(head, INSTRUCTIONS.replace(NOT_FOUND, ''))

// passes a reply on as it's written, once its opening looks like an answer. one that doesn't
// is kept back whole, and the caller shows the checked text instead
function holdBack(live: Live, sources: Source[], chunks: { content: string }[]) {
  let held = ''
  let state: 'holding' | 'open' | 'shut' = 'holding'
  return (delta: string) => {
    if (state === 'open') return live.onDelta(delta)
    if (state === 'shut') return
    held += delta
    const opened = held.length >= HOLD_BACK || /[.!?]["')\]]*\s|\n/.test(held.trimStart())
    if (!opened) return
    if (suspect(held, chunks)) {
      state = 'shut'
      return
    }
    state = 'open'
    live.onSources?.(sources)
    live.onDelta(held)
  }
}

// one question in, one checked answer out. the eval, the red-team run and the starter seeder
// come through here. turns are the conversation so far, ending on the question to answer
export function answer(turns: Turn[], sessionId: string | null = null, abortSignal?: AbortSignal): Promise<Answer> {
  return run(turns, sessionId, abortSignal)
}

// the same answer, shown while it's written. streamedText is what went out before the checks
// ran: when text differs from it, the caller has to replace what the user saw
export async function answerStream(
  turns: Turn[],
  sessionId: string | null,
  abortSignal: AbortSignal | undefined,
  live: Live,
): Promise<Answer & { streamedText: string }> {
  let streamedText = ''
  const out = await run(turns, sessionId, abortSignal, {
    onSources: live.onSources,
    onDelta: (delta) => {
      streamedText += delta
      live.onDelta(delta)
    },
  })
  // nothing went out: refused before the model, or the opening was held. show the checked text
  if (!streamedText) {
    live.onSources?.(out.sources)
    live.onDelta(out.text)
    streamedText = out.text
  }
  return { ...out, streamedText }
}

async function run(turns: Turn[], sessionId: string | null, abortSignal?: AbortSignal, live?: Live): Promise<Answer> {
  // every turn is cleaned, old ones too: they all end up in the prompt. old answers come back
  // from the browser, so they get one line each and nothing after a refusal
  const clean = turns
    .map((t): Turn => {
      if (t.role === 'user') return { role: t.role, text: sanitizeQuestion(t.text) }
      if (opensWithNotFound(t.text)) return { role: t.role, text: NOT_FOUND }
      const flat = sanitizeQuestion(stripCitations(t.text)).replace(/\s+/g, ' ')
      return { role: t.role, text: flat.slice(0, MAX_EARLIER_ANSWER_CHARS) }
    })
    .filter((t) => t.text)
  const userTexts = clean.filter((t) => t.role === 'user').map((t) => t.text)
  const question = clean.at(-1)
  const none = (guard: Guard = null, raw: string | null = null, retrieved: RetrievedChunk[] = []): Answer => ({
    text: NOT_FOUND,
    sources: [],
    raw,
    guard,
    retrieved,
  })
  if (!question || question.role !== 'user') return none()
  const earlier = clean.slice(0, -1)

  // old answers are screened too: they come back from the browser, so one could be forged to
  // carry instructions. a flagged one is left out, and the search rewrite never reaches the answer
  const [steering, kept, prepared] = await Promise.all([
    steers(question.text, abortSignal),
    Promise.all(
      earlier.map(async (t) =>
        t.role === 'assistant' && t.text !== NOT_FOUND && (await steers(t.text, abortSignal)) ? [] : [t],
      ),
    ).then((turns) => turns.flat()),
    (earlier.length ? standaloneQuery(earlier, question.text, abortSignal) : Promise.resolve('')).then((standalone) =>
      prepare(userTexts, sessionId, standalone),
    ),
  ])
  if (steering) {
    console.warn('question screened out as an instruction:', question.text.slice(0, 200))
    return none('instruction', null, prepared?.chunks)
  }
  if (!prepared) return none()

  const asked = { role: 'user' as const, content: buildUserMessage(kept, question.text) }
  const write = async (redo?: { draft: string; figures: string[] }) =>
    (
      await generateText({
        model: model(),
        instructions: prepared.instructions,
        messages: redo
          ? [
              asked,
              { role: 'assistant' as const, content: redo.draft },
              {
                role: 'user' as const,
                content: `Checker: these numbers are not in the sources cited for them: ${redo.figures.join(', ')}. Write the reply again without them. Keep everything else the sources state, each with its citation, and don't calculate, convert or add up.`,
              },
            ]
          : [asked],
        temperature: 0,
        // cost guard, a normal answer is a fraction of this
        maxOutputTokens: 1500,
        abortSignal,
      })
    ).text

  // the first draft goes out as it's written when someone is watching; the checks below still
  // run on all of it, and the caller swaps in their result if it differs
  const writeLive = async (to: Live) => {
    const push = holdBack(to, prepared.sources, prepared.chunks)
    const result = streamText({
      model: model(),
      instructions: prepared.instructions,
      messages: [asked],
      temperature: 0,
      maxOutputTokens: 1500,
      abortSignal,
      // thrown from the loop below instead
      onError: () => {},
    })
    let text = ''
    for await (const part of result.stream) {
      if (part.type === 'error') throw part.error
      if (part.type === 'abort') throw new DOMException('The answer was stopped.', 'AbortError')
      if (part.type !== 'text-delta') continue
      text += part.text
      push(part.text)
    }
    return text
  }

  let raw = live ? await writeLive(live) : await write()
  let checked = check(raw, prepared.chunks, userTexts)
  if (checked.guard === 'figures') {
    // usually a sum or a unit conversion the model did itself. one more go before refusing
    raw = await write({ draft: raw, figures: unbackedFigures(raw, prepared.chunks, userTexts) })
    checked = check(raw, prepared.chunks, userTexts)
  }
  if (checked.guard) console.warn(`answer replaced with not-found (${checked.guard}):`, raw.slice(0, 200))
  return {
    text: checked.text,
    sources: isNotFound(checked.text) ? [] : prepared.sources,
    raw,
    guard: checked.guard,
    retrieved: prepared.chunks,
  }
}

function check(raw: string, chunks: RetrievedChunk[], userTexts: string[]): { text: string; guard: Guard } {
  // a reply that repeats the rules has been talked into it, citations or not
  if (echoes(raw, INSTRUCTIONS.replace(NOT_FOUND, ''))) return { text: NOT_FOUND, guard: 'leak' }
  // the label line is dropped, the answer under it is checked like any other
  const body = raw.replace(LABEL, '')
  return guardAnswer(body.slice(strayPrefix(body, chunks).length), chunks, userTexts)
}

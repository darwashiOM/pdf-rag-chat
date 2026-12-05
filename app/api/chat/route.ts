import {
  APICallError,
  LoadAPIKeyError,
  createUIMessageStream,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
} from 'ai'
import { answerStream } from '@/lib/rag'
import { getSessionId } from '@/lib/session'
import type { ChatMessage } from '@/lib/types'

export const maxDuration = 60

const MAX_QUESTION_CHARS = 4000
// earlier questions (with their answers) sent along for context
const MAX_HISTORY = 6
const MAX_BODY_BYTES = 1_000_000

const bad = (error: string) => Response.json({ error }, { status: 400 })

// a corrected answer replaces the draft that was streamed, same rule as the client
const textOf = (m: ChatMessage) => {
  const final = m.parts.flatMap((p) => (p.type === 'data-final' && typeof p.data?.text === 'string' ? [p.data.text] : []))
  const text = final.length ? final.at(-1)! : m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('')
  return text.trim()
}

// what the user sees when something breaks mid-answer; details stay in the server log
function userMessage(error: unknown): string {
  console.error('chat failed:', error)
  if (LoadAPIKeyError.isInstance(error)) {
    return "The AI service isn't set up on this server, so questions can't be answered right now."
  }
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 401 || error.statusCode === 403) {
      return "The AI service rejected this server's credentials, so questions can't be answered right now."
    }
    if (error.statusCode === 429) {
      return 'The AI service is busy or over its usage limit. Wait a moment and try again.'
    }
    return "The AI service didn't respond properly. Please try again."
  }
  if (error instanceof Error && error.name === 'NeonDbError') {
    return "Couldn't reach the document database. Please try again."
  }
  return 'Something went wrong while answering. Please try again.'
}

export async function POST(req: Request) {
  // don't parse megabytes of json just to reject it
  if (Number(req.headers.get('content-length')) > MAX_BODY_BYTES) {
    return Response.json({ error: 'This conversation is too long. Start a new chat.' }, { status: 413 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return bad('Request body must be JSON.')
  }

  const raw = (body as { messages?: unknown } | null)?.messages
  if (!Array.isArray(raw) || raw.length === 0) {
    return bad('Send at least one message.')
  }
  const checked = await safeValidateUIMessages<ChatMessage>({ messages: raw })
  if (!checked.success) return bad("Those messages aren't in a format this chat understands.")

  // text only: data parts and anything else the client sends never reach the model
  const history = checked.data
    .flatMap((m) => (m.role === 'system' ? [] : [{ role: m.role, text: textOf(m) }]))
    .filter((m) => m.text)

  const last = history.at(-1)
  if (!last || last.role !== 'user') return bad('Type a question first.')

  // the last few questions, each with the answer it got
  const firstKept = history
    .flatMap((m, i) => (m.role === 'user' ? [i] : []))
    .slice(-MAX_HISTORY)[0]
  const turns = history.slice(firstKept)
  // every question, not just the last: they all reach the embedding and chat models
  if (turns.some((t) => t.role === 'user' && t.text.length > MAX_QUESTION_CHARS)) {
    return bad(`That question is too long. Keep it under ${MAX_QUESTION_CHARS} characters.`)
  }
  const sessionId = await getSessionId()

  const stream = createUIMessageStream<ChatMessage>({
    onError: userMessage,
    async execute({ writer }) {
      // retrieval and the model run in here so their failures reach the client as a readable
      // stream error. the answer goes out as it's written and is checked at the end (lib/rag.ts)
      writer.write({ type: 'start' })
      let open = false
      try {
        const { text, streamedText } = await answerStream(turns, sessionId, req.signal, {
          onSources: (sources) => {
            if (sources.length > 0) writer.write({ type: 'data-sources', data: sources })
          },
          onDelta: (delta) => {
            if (!open) writer.write({ type: 'text-start', id: 'answer' })
            open = true
            writer.write({ type: 'text-delta', id: 'answer', delta })
          },
        })
        writer.write({ type: 'text-end', id: 'answer' })
        // the checks changed it: this is the answer, not what was streamed
        if (text !== streamedText) writer.write({ type: 'data-final', data: { text } })
        writer.write({ type: 'finish' })
      } catch (error) {
        // stop button: nobody is listening, and it isn't a failure
        if (req.signal.aborted) return
        throw error
      }
    },
  })

  return createUIMessageStreamResponse({ stream })
}

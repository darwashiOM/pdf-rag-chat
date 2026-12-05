import type { ChatMessage, Source } from '@/lib/types'

export function textOf(message: ChatMessage): string {
  let out = ''
  for (const part of message.parts) {
    if (part.type === 'text') out += part.text
  }
  return out
}

// the server's corrected answer, when the checked text differs from what streamed
function finalOf(message: ChatMessage): string | null {
  for (const part of message.parts) {
    if (part.type === 'data-final' && typeof part.data?.text === 'string') return part.data.text
  }
  return null
}

export const wasReplaced = (message: ChatMessage) => finalOf(message) !== null

// the answer to show, store and cite from
export function answerTextOf(message: ChatMessage): string {
  return finalOf(message) ?? textOf(message)
}

export function sourcesOf(message: ChatMessage): Source[] {
  for (const part of message.parts) {
    if (part.type === 'data-sources' && Array.isArray(part.data)) return part.data
  }
  return []
}

// the stream ended before its text did: stopped, left mid-answer, or cut off
export function isCutShort(message: ChatMessage): boolean {
  return !wasReplaced(message) && message.parts.some((p) => p.type === 'text' && p.state === 'streaming')
}

// text that is still arriving (or never finished): no half marker like "[1", no lone "**"
export function withoutLooseEnd(text: string): string {
  let out = text.replace(/\s*\[[\d,\s]*$/, '')
  const lastLine = out.slice(out.lastIndexOf('\n') + 1)
  // an odd one out is a bold run still being written
  const stars = lastLine.match(/\*\*/g)?.length ?? 0
  if (stars % 2 === 1) {
    const at = out.lastIndexOf('**')
    out = out.slice(0, at) + out.slice(at + 2)
  }
  return out.replace(/\*$/, '')
}

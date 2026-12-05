import type { UIMessage } from 'ai'

export const NOT_FOUND = "I couldn't find that in the uploaded documents."

export type TextItem = {
  str: string
  x: number
  y: number
  width: number
  fontSize: number
}

// fractions of the page's width and height, origin top-left
export type Rect = { x: number; y: number; w: number; h: number }

// where a run of a page's markdown (start..end) sits on the page
export type Span = Rect & { start: number; end: number }

export type Sentence = { text: string; rects: Rect[] }

export type PageText = { page: number; markdown: string; spans?: Span[] }

export type Chunk = {
  page: number
  chunkIndex: number
  heading: string | null
  content: string
  // every sentence of content with its boxes on the page, saved so a citation can highlight it
  sentences: Sentence[]
}

export type Highlight = {
  page: number
  rects: Rect[]
  sentence: string
  confidence: 'high' | 'low'
  // true = rects are the whole passage (or empty), not one sentence
  fallback: boolean
}

export type Source = {
  chunkId: string
  n: number
  documentId: string
  filename: string
  page: number
  url: string
  snippet: string
}

export type RetrievedChunk = Source & { content: string }

export type DocStatus = 'processing' | 'ready' | 'failed'

export type DocumentRow = {
  id: string
  filename: string
  blobUrl: string
  pageCount: number | null
  status: DocStatus
  error: string | null
  createdAt: string
  sample: boolean
  contentHash: string | null
  // questions this upload can answer, written at ingest. empty for samples and older uploads
  suggestedQuestions: string[]
}

// final = the checked answer, sent only when it differs from the text that streamed
export type ChatMessage = UIMessage<never, { sources: Source[]; final: { text: string } }>

// message is safe to show to the user
export class IngestError extends Error {
  status: number
  constructor(message: string, status = 422) {
    super(message)
    this.name = 'IngestError'
    this.status = status
  }
}

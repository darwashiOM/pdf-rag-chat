import { embedMany } from 'ai'
import { EMBEDDING_MODEL, openai } from '@/lib/openai'

const TIMEOUT_MS = 30_000
const model = openai.embedding(EMBEDDING_MODEL)

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const { embeddings } = await embedMany({
    model,
    values: texts,
    // one signal for the whole call, retries included, so a hung request can't sit there
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return embeddings
}

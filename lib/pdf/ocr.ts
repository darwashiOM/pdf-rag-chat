import { generateText } from 'ai'
import { openai } from '@/lib/openai'

export const OCR_MODEL = process.env.OCR_MODEL ?? 'gpt-4.1-mini'
export const MAX_OCR_IMAGES = 20
const CONCURRENCY = 4
const TIMEOUT_MS = 30_000

const PROMPT = `Transcribe all text in this image exactly as written, including numbers, units and symbols such as ≥ or ±.
Render tables as markdown tables.
For a chart or diagram, give its title, axis labels, legend and any values that are printed on it.
Reply with the transcription only: no preamble, no commentary, nothing that is not printed in the image.
If the image has no informational text (a photo, decoration or logo), reply with exactly NONE.`

export type Ocr = (png: Uint8Array) => Promise<string>
export type OcrJob = { page: number; png: Uint8Array }

export const ocrImage: Ocr = async (png) => {
  const { text } = await generateText({
    model: openai.chat(OCR_MODEL),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: PROMPT },
          { type: 'file', data: png, mediaType: 'image/png' },
        ],
      },
    ],
    temperature: 0,
    maxOutputTokens: 2000,
    maxRetries: 1,
    // one signal for the whole call, so a retry can't stretch it past the timeout
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return text
}

// the model says NONE for photos and logos
export function cleanOcrText(raw: string): string {
  const text = raw.trim()
  return /^none\.?$/i.test(text) ? '' : text
}

// a failed call only loses that image, never the ingest
export async function ocrAll(
  jobs: OcrJob[],
  ocr: Ocr = ocrImage,
): Promise<{ texts: Map<number, string[]>; failed: number }> {
  const results = new Array<string>(jobs.length).fill('')
  let failed = 0
  let next = 0
  async function worker() {
    while (next < jobs.length) {
      const i = next++
      try {
        results[i] = cleanOcrText(await ocr(jobs[i].png))
      } catch (err) {
        failed++
        console.error(`ocr failed on page ${jobs[i].page}:`, err instanceof Error ? err.message : err)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker))

  const texts = new Map<number, string[]>()
  jobs.forEach((job, i) => {
    if (!results[i]) return
    texts.set(job.page, [...(texts.get(job.page) ?? []), results[i]])
  })
  return { texts, failed }
}

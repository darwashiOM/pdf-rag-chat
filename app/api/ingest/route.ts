import { z } from 'zod'
import { isOwnBlobUrl } from '@/lib/blob-url'
import { ingestDocument } from '@/lib/ingest'
import { getSessionId } from '@/lib/session'
import { IngestError } from '@/lib/types'

export const maxDuration = 300

const bodySchema = z.object({
  url: z.string().min(1).max(2000),
  filename: z.string().trim().min(1).max(255),
  // the client's own hash. accepted but unused: ingest re-hashes the bytes it downloads
  hash: z.string().optional(),
})

export async function POST(request: Request) {
  let json: unknown
  try {
    json = await request.json()
  } catch {
    return Response.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(json)
  if (!parsed.success) {
    return Response.json({ error: 'A file url and a filename are required.' }, { status: 400 })
  }
  if (!isOwnBlobUrl(parsed.data.url)) {
    return Response.json(
      { error: "That file isn't in this app's storage. Please upload it here first." },
      { status: 400 },
    )
  }

  try {
    const { url, filename } = parsed.data
    return Response.json(await ingestDocument({ url, filename, sessionId: await getSessionId() }))
  } catch (err) {
    if (err instanceof IngestError) {
      return Response.json({ error: err.message }, { status: err.status })
    }
    console.error('ingest failed', err)
    return Response.json(
      { error: 'Something went wrong while processing this PDF. Please try again.' },
      { status: 500 },
    )
  }
}

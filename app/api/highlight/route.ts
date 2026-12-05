import { z } from 'zod'
import { sql } from '@/lib/db'
import { highlightFor } from '@/lib/highlight'
import { getSessionId } from '@/lib/session'
import type { Highlight, Sentence } from '@/lib/types'

const bodySchema = z.object({
  // chunks.id is a bigint, sent as a string
  chunkId: z.string().regex(/^\d{1,18}$/),
  // the answer sentence the [n] marker follows
  claim: z.string().max(1000),
})

const bad = (error: string) => Response.json({ error }, { status: 400 })

export async function POST(req: Request) {
  let json: unknown
  try {
    json = await req.json()
  } catch {
    return bad('Request body must be JSON.')
  }
  const body = bodySchema.safeParse(json)
  if (!body.success) return bad('Send a chunkId and a claim of up to 1000 characters.')

  try {
    const sessionId = await getSessionId()
    // same scope as retrieval: your own uploads plus the shared samples
    const rows = (await sql`
      select c.page, c.sentences
      from chunks c
      join documents d on d.id = c.document_id
      where c.id = ${body.data.chunkId}
        and d.status = 'ready'
        and (d.session_id is null or d.session_id = ${sessionId})
    `) as { page: number; sentences: Sentence[] | null }[]
    if (rows.length === 0) return Response.json({ error: "That source wasn't found." }, { status: 404 })

    const highlight: Highlight = { page: rows[0].page, ...highlightFor(body.data.claim, rows[0].sentences) }
    return Response.json(highlight)
  } catch (err) {
    console.error('highlight failed', err)
    return Response.json({ error: "Couldn't find where that is on the page. Please try again." }, { status: 500 })
  }
}

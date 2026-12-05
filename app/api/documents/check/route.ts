import { z } from 'zod'
import { findDuplicate } from '@/lib/documents'
import { isSha256Hex } from '@/lib/hash'
import { getSessionId } from '@/lib/session'

const bodySchema = z.object({ hash: z.string().refine(isSha256Hex) })

// the browser hashes the file and asks here first, so a repeat never gets uploaded at all
export async function POST(request: Request) {
  let json: unknown
  try {
    json = await request.json()
  } catch {
    return Response.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(json)
  if (!parsed.success) {
    return Response.json({ error: "That file hash isn't valid." }, { status: 400 })
  }

  try {
    const duplicate = await findDuplicate(parsed.data.hash, await getSessionId())
    return Response.json({ duplicate })
  } catch (err) {
    console.error('duplicate check failed', err)
    return Response.json(
      { error: "Couldn't check whether this file was already uploaded. Please try again." },
      { status: 500 },
    )
  }
}

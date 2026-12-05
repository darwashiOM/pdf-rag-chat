import { z } from 'zod'
import { deleteDocument, hideSample } from '@/lib/documents'
import { getSessionId } from '@/lib/session'

const idSchema = z.uuid()

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = idSchema.safeParse((await params).id)
  if (!id.success) {
    return Response.json({ error: "That document id isn't valid." }, { status: 400 })
  }

  try {
    const sessionId = await getSessionId()
    if (await deleteDocument(id.data, sessionId)) return Response.json({ ok: true })
    // not yours to delete. a shared sample only leaves this browser's library
    if (await hideSample(id.data, sessionId)) return Response.json({ ok: true, hidden: true })
    return Response.json({ error: "That document wasn't found." }, { status: 404 })
  } catch (err) {
    console.error('delete document failed', err)
    return Response.json(
      { error: "Couldn't delete that document. Please try again." },
      { status: 500 },
    )
  }
}

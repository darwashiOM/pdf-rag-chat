import { z } from 'zod'
import { deleteDocument } from '@/lib/documents'
import { getSessionId } from '@/lib/session'

const idSchema = z.uuid()

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = idSchema.safeParse((await params).id)
  if (!id.success) {
    return Response.json({ error: "That document id isn't valid." }, { status: 400 })
  }

  try {
    const deleted = await deleteDocument(id.data, await getSessionId())
    if (!deleted) return Response.json({ error: "That document wasn't found." }, { status: 404 })
    return Response.json({ ok: true })
  } catch (err) {
    console.error('delete document failed', err)
    return Response.json(
      { error: "Couldn't delete that document. Please try again." },
      { status: 500 },
    )
  }
}

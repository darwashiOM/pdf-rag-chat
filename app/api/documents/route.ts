import { listDocuments } from '@/lib/documents'
import { getSessionId } from '@/lib/session'

export async function GET() {
  try {
    return Response.json({ documents: await listDocuments(await getSessionId()) })
  } catch (err) {
    console.error('list documents failed', err)
    return Response.json(
      { error: "Couldn't load your documents. Please try again." },
      { status: 500 },
    )
  }
}

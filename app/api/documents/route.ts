import { hiddenSampleIds, listDocuments } from '@/lib/documents'
import { getSessionId } from '@/lib/session'

export async function GET() {
  try {
    const sessionId = await getSessionId()
    const [documents, hidden] = await Promise.all([listDocuments(sessionId), hiddenSampleIds(sessionId)])
    return Response.json({ documents, hiddenSamples: hidden.length })
  } catch (err) {
    console.error('list documents failed', err)
    return Response.json(
      { error: "Couldn't load your documents. Please try again." },
      { status: 500 },
    )
  }
}

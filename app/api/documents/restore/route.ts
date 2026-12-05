import { listDocuments, restoreSamples } from '@/lib/documents'
import { getSessionId } from '@/lib/session'

// brings back every sample this browser removed
export async function POST() {
  try {
    const sessionId = await getSessionId()
    await restoreSamples(sessionId)
    return Response.json({ documents: await listDocuments(sessionId), hiddenSamples: 0 })
  } catch (err) {
    console.error('restore samples failed', err)
    return Response.json(
      { error: "Couldn't restore the sample documents. Please try again." },
      { status: 500 },
    )
  }
}

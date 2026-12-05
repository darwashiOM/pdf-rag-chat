import { connection } from 'next/server'
import { hiddenSampleIds } from '@/lib/documents'
import { getSessionId } from '@/lib/session'
import { listStarterAnswers } from '@/lib/starter-answers'

export async function GET() {
  try {
    // always at request time: the build must never try to prerender this from the database
    await connection()
    const [starters, hidden] = await Promise.all([
      listStarterAnswers(),
      hiddenSampleIds(await getSessionId()),
    ])
    // an answer that leans on a sample this browser removed gets asked live instead
    const gone = new Set(hidden)
    return Response.json(
      { starters: starters.filter((s) => !s.sources.some((src) => gone.has(src.documentId))) },
      // depends on what this browser removed, so it can't sit in a shared cache
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('list starters failed', err)
    return Response.json(
      { error: "Couldn't load the starter answers." },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

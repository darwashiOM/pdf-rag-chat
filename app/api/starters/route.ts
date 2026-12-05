import { connection } from 'next/server'
import { listStarterAnswers } from '@/lib/starter-answers'

export async function GET() {
  try {
    // always at request time: the build must never try to prerender this from the database
    await connection()
    return Response.json(
      { starters: await listStarterAnswers() },
      // same for every visitor and only changes on a reset, so a minute of caching is safe
      { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } },
    )
  } catch (err) {
    console.error('list starters failed', err)
    return Response.json(
      { error: "Couldn't load the starter answers." },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

import { cookies } from 'next/headers'
import { z } from 'zod'

const COOKIE = 'sid'

// no accounts: a random id in a cookie keeps each browser's uploads separate.
// it's separation, not security.
export async function getSessionId(): Promise<string> {
  const jar = await cookies()
  const existing = jar.get(COOKIE)?.value
  if (existing && z.uuid().safeParse(existing).success) return existing

  const id = crypto.randomUUID()
  jar.set(COOKIE, id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  })
  return id
}

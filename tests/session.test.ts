import { beforeEach, describe, expect, it, vi } from 'vitest'

const jar = vi.hoisted(() => ({ value: undefined as string | undefined, set: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (jar.value === undefined ? undefined : { value: jar.value }),
    set: jar.set,
  }),
}))

import { getSessionId } from '@/lib/session'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

describe('getSessionId', () => {
  beforeEach(() => jar.set.mockClear())

  it('keeps a valid cookie', async () => {
    jar.value = '3f2b8c1e-6d4a-4b7e-9c1d-2a5e8f0b7c6d'
    expect(await getSessionId()).toBe(jar.value)
    expect(jar.set).not.toHaveBeenCalled()
  })

  it('replaces a missing or made-up cookie with a fresh http-only uuid', async () => {
    for (const value of [undefined, '../../etc/passwd', '-'.repeat(36)]) {
      jar.value = value
      const id = await getSessionId()
      expect(id).toMatch(UUID)
      expect(jar.set).toHaveBeenLastCalledWith('sid', id, expect.objectContaining({ httpOnly: true }))
    }
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

const { deleteDocument, hideSample } = vi.hoisted(() => ({ deleteDocument: vi.fn(), hideSample: vi.fn() }))
vi.mock('@/lib/documents', () => ({ deleteDocument, hideSample }))
vi.mock('@/lib/session', () => ({ getSessionId: async () => 'session-1' }))

import { DELETE } from '@/app/api/documents/[id]/route'

const ID = '3f2b8c1e-6d4a-4b7e-9c1d-2a5e8f0b7c6d'
const del = (id: string) => DELETE(new Request('http://localhost'), { params: Promise.resolve({ id }) })

describe('DELETE /api/documents/[id]', () => {
  beforeEach(() => {
    deleteDocument.mockReset()
    hideSample.mockReset()
  })

  it('rejects an id that is not a uuid without touching the database', async () => {
    const res = await del('1; drop table documents')
    expect(res.status).toBe(400)
    expect(deleteDocument).not.toHaveBeenCalled()
  })

  it("deletes the caller's own document", async () => {
    deleteDocument.mockResolvedValueOnce(true)
    const res = await del(ID)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(deleteDocument).toHaveBeenCalledWith(ID, 'session-1')
    expect(hideSample).not.toHaveBeenCalled()
  })

  it('hides a shared sample for this session instead of deleting it', async () => {
    deleteDocument.mockResolvedValueOnce(false)
    hideSample.mockResolvedValueOnce(true)
    const res = await del(ID)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, hidden: true })
    expect(hideSample).toHaveBeenCalledWith(ID, 'session-1')
  })

  it("is a 404 when nothing matched (someone else's upload, an unknown id)", async () => {
    deleteDocument.mockResolvedValueOnce(false)
    hideSample.mockResolvedValueOnce(false)
    const res = await del(ID)
    expect(res.status).toBe(404)
    expect((await res.json()).error).toMatch(/wasn't found/)
  })

  it('hides database errors behind a plain message', async () => {
    deleteDocument.mockRejectedValueOnce(new Error('connection to 10.0.0.5 refused'))
    const res = await del(ID)
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toMatch(/10\.0\.0\.5/)
  })
})

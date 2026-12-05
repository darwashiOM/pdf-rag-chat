import { afterEach, describe, expect, it, vi } from 'vitest'
import { isOwnBlobUrl } from '@/lib/blob-url'

describe('isOwnBlobUrl', () => {
  afterEach(() => vi.unstubAllEnvs())

  it("rejects someone else's blob store when the token says which one is ours", () => {
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_AbC123_secret')
    expect(isOwnBlobUrl('https://abc123.public.blob.vercel-storage.com/report.pdf')).toBe(true)
    expect(isOwnBlobUrl('https://other.public.blob.vercel-storage.com/report.pdf')).toBe(false)
  })

  it('accepts a blob store url', () => {
    expect(isOwnBlobUrl('https://abc123.public.blob.vercel-storage.com/report-x1y2.pdf')).toBe(true)
  })

  it('rejects http', () => {
    expect(isOwnBlobUrl('http://abc123.public.blob.vercel-storage.com/report.pdf')).toBe(false)
  })

  it('rejects another host', () => {
    expect(isOwnBlobUrl('https://example.com/report.pdf')).toBe(false)
  })

  it('rejects a lookalike with the suffix in the path', () => {
    expect(isOwnBlobUrl('https://evil.com/x.public.blob.vercel-storage.com/report.pdf')).toBe(false)
  })

  it('rejects a lookalike host that only ends with the bare suffix', () => {
    expect(isOwnBlobUrl('https://evilpublic.blob.vercel-storage.com/report.pdf')).toBe(false)
    expect(isOwnBlobUrl('https://abc.public.blob.vercel-storage.com.evil.com/report.pdf')).toBe(false)
  })

  it('rejects credentials, custom ports and junk', () => {
    expect(isOwnBlobUrl('https://user:pw@abc.public.blob.vercel-storage.com/a.pdf')).toBe(false)
    expect(isOwnBlobUrl('https://abc.public.blob.vercel-storage.com:8443/a.pdf')).toBe(false)
    expect(isOwnBlobUrl('not a url')).toBe(false)
    expect(isOwnBlobUrl('')).toBe(false)
  })
})

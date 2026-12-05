export const MAX_PDF_BYTES = 25 * 1024 * 1024

const BLOB_HOST_SUFFIX = '.public.blob.vercel-storage.com'

// the token is vercel_blob_rw_<store id>_<secret>, and the store id is the first label of the host
const ownStore = () => process.env.BLOB_READ_WRITE_TOKEN?.split('_')[3]?.toLowerCase()

// ingest fetches whatever url it's handed, so only our blob store gets through
// (any vercel blob store if there's no token to tell which one is ours)
export function isOwnBlobUrl(url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  const store = ownStore()
  return (
    u.protocol === 'https:' &&
    (!store || u.hostname === store + BLOB_HOST_SUFFIX) &&
    u.hostname.endsWith(BLOB_HOST_SUFFIX) &&
    u.hostname.length > BLOB_HOST_SUFFIX.length &&
    u.port === '' &&
    u.username === '' &&
    u.password === ''
  )
}

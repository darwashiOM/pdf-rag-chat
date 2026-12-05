import { del } from '@vercel/blob'
import { sql } from '@/lib/db'
import type { DocStatus, DocumentRow } from '@/lib/types'

type Row = {
  id: string
  filename: string
  blob_url: string
  page_count: number | null
  status: DocStatus
  error: string | null
  created_at: Date | string
  session_id: string | null
  content_hash: string | null
}

const STALE_MS = 10 * 60 * 1000

function toDocument(r: Row): DocumentRow {
  // an ingest killed mid-run never gets to mark its row failed, so call it failed here
  const stale = r.status === 'processing' && Date.now() - new Date(r.created_at).getTime() > STALE_MS
  return {
    id: r.id,
    filename: r.filename,
    blobUrl: r.blob_url,
    pageCount: r.page_count,
    status: stale ? 'failed' : r.status,
    error: stale ? 'Processing was interrupted. Remove it and upload again.' : r.error,
    createdAt: new Date(r.created_at).toISOString(),
    sample: r.session_id === null,
    contentHash: r.content_hash,
  }
}

// with a session: that browser's uploads plus the shared samples. without: everything (scripts)
export async function listDocuments(sessionId?: string): Promise<DocumentRow[]> {
  const all = sessionId === undefined
  const rows = (await sql`
    select id, filename, blob_url, page_count, status, error, created_at, session_id, content_hash
    from documents
    where ${all} or session_id is null or session_id = ${sessionId ?? null}
    order by session_id is null desc, created_at desc
  `) as Row[]
  return rows.map(toDocument)
}

// dedupe is per browser session plus the shared samples, so two visitors each keep their own copy.
// failed uploads don't count, and neither does a 'processing' row old enough to be a crashed ingest.
export async function findDuplicate(hash: string, sessionId: string | null): Promise<DocumentRow | null> {
  const rows = (await sql`
    select id, filename, blob_url, page_count, status, error, created_at, session_id, content_hash
    from documents
    where content_hash = ${hash}
      and (session_id is null or session_id = ${sessionId})
      and (status = 'ready' or (status = 'processing' and created_at > now() - interval '10 minutes'))
    order by created_at, id
    limit 1
  `) as Row[]
  return rows[0] ? toDocument(rows[0]) : null
}

// chunks go with the row (cascade). false means nothing matched.
// with a session you can only delete your own uploads, never the samples
export async function deleteDocument(id: string, sessionId?: string): Promise<boolean> {
  const all = sessionId === undefined
  const rows = (await sql`
    delete from documents
    where id = ${id} and (${all} or session_id = ${sessionId ?? null})
    returning blob_url
  `) as { blob_url: string }[]

  for (const { blob_url } of rows) await deleteBlob(blob_url)
  return rows.length > 0
}

// a missing or stuck blob should never fail whatever we were really doing
export async function deleteBlob(url: string): Promise<void> {
  try {
    await del(url)
  } catch (err) {
    console.error('blob delete failed', err)
  }
}

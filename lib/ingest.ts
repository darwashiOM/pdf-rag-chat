import { isOwnBlobUrl, MAX_PDF_BYTES } from '@/lib/blob-url'
import { chunkPages, embedInput } from '@/lib/chunk'
import { sql } from '@/lib/db'
import { deleteBlob, unhideSample } from '@/lib/documents'
import { embedTexts } from '@/lib/embed'
import { sha256Hex } from '@/lib/hash'
import { extractPages } from '@/lib/pdf/extract'
import { suggestQuestions } from '@/lib/suggest'
import { IngestError, type Chunk } from '@/lib/types'

const BATCH = 100
const TOO_BIG = 'This PDF is over the 25 MB limit.'
const GENERIC = 'Something went wrong while processing this PDF. Please try again.'

async function download(url: string): Promise<Uint8Array> {
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  } catch (err) {
    console.error('blob fetch failed', err)
    throw new IngestError("Couldn't download the uploaded file. Please try uploading it again.", 502)
  }
  if (!res.ok) {
    throw new IngestError("The uploaded file couldn't be found. Please upload it again.", 404)
  }
  // check the header first so we don't pull a huge file into memory
  if (Number(res.headers.get('content-length')) > MAX_PDF_BYTES) {
    await res.body?.cancel()
    throw new IngestError(TOO_BIG, 413)
  }
  const data = new Uint8Array(await res.arrayBuffer())
  if (data.byteLength > MAX_PDF_BYTES) throw new IngestError(TOO_BIG, 413)
  if (data.byteLength === 0) throw new IngestError('This file is empty.')
  return data
}

async function insertChunks(documentId: string, chunks: Chunk[], embeddings: number[][]) {
  const params: unknown[] = []
  const tuples = chunks.map((c, i) => {
    const b = params.length
    params.push(
      documentId,
      c.page,
      c.chunkIndex,
      c.heading,
      c.content,
      JSON.stringify(embeddings[i]),
      JSON.stringify(c.sentences),
    )
    return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}::vector, $${b + 7}::jsonb)`
  })
  await sql.query(
    `insert into chunks (document_id, page, chunk_index, heading, content, embedding, sentences) values ${tuples.join(', ')}`,
    params,
  )
}

type Existing = { id: string; page_count: number | null; blob_url: string; chunks: number }

// stamps our row with its hash and looks for an earlier copy in one go. the advisory lock
// makes two ingests of the same file take turns, so exactly one of them sees no duplicate.
async function claimHash(
  documentId: string,
  hash: string,
  sessionId: string | null,
): Promise<Existing | null> {
  const results = await sql.transaction([
    sql`select pg_advisory_xact_lock(hashtext(${hash}))`,
    sql`update documents set content_hash = ${hash} where id = ${documentId}`,
    sql`
      select d.id, d.page_count, d.blob_url,
        (select count(*)::int from chunks c where c.document_id = d.id) as chunks
      from documents d
      where d.content_hash = ${hash}
        and d.id <> ${documentId}
        and (d.session_id is null or d.session_id = ${sessionId})
        and (d.status = 'ready' or (d.status = 'processing' and d.created_at > now() - interval '10 minutes'))
      order by d.created_at, d.id
      limit 1
    `,
  ])
  return (results[2] as Existing[])[0] ?? null
}

// someone could hand us a url another document already uses, so don't pull the file out from under it
async function deleteBlobIfUnused(url: string) {
  const rows = await sql`select 1 from documents where blob_url = ${url} and status <> 'failed' limit 1`
  if (rows.length === 0) await deleteBlob(url)
}

export type IngestResult = {
  documentId: string
  pages: number
  chunks: number
  skipped: number
  duplicate: boolean // true = this file was already here, documentId is the existing copy
}

export async function ingestDocument(input: {
  url: string
  filename: string
  sessionId?: string | null // null = shared sample
}): Promise<IngestResult> {
  const { url, filename, sessionId = null } = input
  if (!isOwnBlobUrl(url)) {
    throw new IngestError("That file isn't in this app's storage. Please upload it here first.", 400)
  }

  const rows = (await sql`
    insert into documents (filename, blob_url, session_id)
    values (${filename}, ${url}, ${sessionId}) returning id
  `) as { id: string }[]
  const documentId = rows[0].id

  try {
    const data = await download(url)

    // hash what we actually downloaded, never what the client says it sent
    const existing = await claimHash(documentId, await sha256Hex(data), sessionId)
    if (existing) {
      // it may be a sample this browser removed: bring it back rather than keep a second copy
      if (sessionId) await unhideSample(existing.id, sessionId)
      // row first: two duplicates of one url would otherwise each see the other's row and keep the blob
      await sql`delete from documents where id = ${documentId}`
      await deleteBlobIfUnused(url)
      return {
        documentId: existing.id,
        pages: existing.page_count ?? 0,
        chunks: existing.chunks,
        skipped: 0,
        duplicate: true,
      }
    }

    const { totalPages, pages, skipped } = await extractPages(data)

    const chunks: Chunk[] = chunkPages(pages)

    // a batch at a time, so a big document is never one huge request or insert
    for (let i = 0; i < chunks.length; i += BATCH) {
      const batch = chunks.slice(i, i + BATCH)
      let embeddings: number[][]
      try {
        embeddings = await embedTexts(batch.map((c) => embedInput(filename, c)))
      } catch (err) {
        console.error('embedding failed:', err instanceof Error ? err.message : err)
        throw new IngestError("Couldn't index this PDF right now. Please try again in a moment.", 502)
      }
      await insertChunks(documentId, batch, embeddings)
    }

    // samples have their curated starters, so only uploads get these
    const questions = sessionId ? await suggestQuestions(filename, chunks.map((c) => c.content)) : null

    await sql`
      update documents
      set status = 'ready', page_count = ${totalPages}, error = null,
        suggested_questions = ${questions ? JSON.stringify(questions) : null}::jsonb
      where id = ${documentId}
    `
    return { documentId, pages: totalPages, chunks: chunks.length, skipped, duplicate: false }
  } catch (err) {
    const message = err instanceof IngestError ? err.message : GENERIC
    // best effort: if the db itself is down this fails too, and the original error matters more
    try {
      await sql`delete from chunks where document_id = ${documentId}`
      await sql`update documents set status = 'failed', error = ${message} where id = ${documentId}`
      // failed docs can't be opened, so the file would just sit there orphaned
      await deleteBlobIfUnused(url)
    } catch (cleanupErr) {
      console.error('could not mark document failed', cleanupErr)
    }
    throw err
  }
}

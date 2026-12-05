import { sql } from './db'
import { embedTexts } from './embed'
import { snippetOf } from './prompt'
import type { RetrievedChunk } from './types'

type Row = {
  id: string
  document_id: string
  filename: string
  blob_url: string
  page: number
  content: string
}

// the session's uploads plus the samples it hasn't removed (all samples when there's no session)
async function search(embedding: number[], k: number, sessionId: string | null): Promise<Row[]> {
  const vector = JSON.stringify(embedding)
  return (await sql`
    select c.id, c.document_id, d.filename, d.blob_url, c.page, c.content
    from chunks c
    join documents d on d.id = c.document_id
    where d.status = 'ready' and (d.session_id is null or d.session_id = ${sessionId})
      and not exists (
        select 1 from hidden_samples h where h.document_id = d.id and h.session_id = ${sessionId}
      )
    order by c.embedding <=> ${vector}::vector
    limit ${k}
  `) as Row[]
}

// best k chunks across the queries. they take turns (first query first), so one query's
// matches can't crowd out another's
export async function retrieve(
  queries: string[],
  k = 8,
  sessionId: string | null = null,
): Promise<RetrievedChunk[]> {
  const embeddings = await embedTexts(queries)
  const lists = await Promise.all(embeddings.map((e) => search(e, k, sessionId)))

  const picked = new Map<string, Row>()
  for (let rank = 0; rank < k && picked.size < k; rank++) {
    for (const list of lists) {
      const row = list[rank]
      if (row && picked.size < k && !picked.has(String(row.id))) picked.set(String(row.id), row)
    }
  }

  return [...picked.values()].map((r, i) => ({
    n: i + 1,
    chunkId: String(r.id),

    documentId: r.document_id,
    filename: r.filename,
    page: r.page,
    url: r.blob_url,
    snippet: snippetOf(r.content),
    content: r.content,
  }))
}

import './env'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { contains, indexProblems, sentenceProblem, wordCoverage } from './coverage-util'

// Is the whole of each sample PDF in the index, or only part of it?
// 1. structural: every page's words are in that page's stored chunks, and every chunk has
//    its sentence positions saved (what citation highlights are drawn from)
// 2. positional: questions aimed at the start, middle and end each pull back the right page
// Read-only. The only model calls are one small embedding per question.

const SAMPLES = 'samples'
const QUESTIONS = 'eval/coverage.json'
const MIN_WORD_COVERAGE = 0.98
const MIN_HIT_RATE = 0.9
const DIMS = 1536

type Row = {
  position: string
  question: string
  expectFile: string
  expectPages: number[] // any-of
  mustAppearInSource: string
}

type ChunkRow = {
  document_id: string
  page: number
  chunk_index: number
  content: string
  dims: number
  sentences: { text: string; rects: { x: number; y: number; w: number; h: number }[] }[] | null
}

function msg(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}

function table(rows: string[][]) {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)))
  for (const r of rows) console.log(r.map((cell, c) => cell.padEnd(widths[c])).join('  ').trimEnd())
}

async function main() {
  const { sql } = await import('../lib/db')
  const { extractPages } = await import('../lib/pdf/extract')
  const { prepare } = await import('../lib/rag')
  const { snippetOf } = await import('../lib/prompt')
  // stub ocr so this never calls a model
  const noOcr = { ocr: async () => '' }

  const docs = (await sql`
    select id, filename, page_count from documents
    where session_id is null and status = 'ready'
    order by created_at desc
  `) as { id: string; filename: string; page_count: number | null }[]
  const chunks = (await sql`
    select c.document_id, c.page, c.chunk_index, c.content, vector_dims(c.embedding) as dims, c.sentences
    from chunks c join documents d on d.id = c.document_id
    where d.session_id is null and d.status = 'ready'
    order by c.chunk_index
  `) as ChunkRow[]

  // ---- 1. structural ----
  const names = readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith('.pdf')).sort()
  if (names.length === 0) throw new Error(`There are no PDFs in ${SAMPLES}/ to check.`)

  const problems: string[] = []
  const out = [['file', 'pages', 'with text', 'with chunks', 'min word cov', 'chunks', 'last chunk page', 'sentences with boxes']]
  for (const name of names) {
    const doc = docs.find((d) => d.filename === name) // newest if it was seeded twice
    if (!doc) {
      problems.push(`${name}: not ingested as a sample. Run npm run reset.`)
      out.push([name, '-', '-', '-', '-', '0', '-', '-'])
      continue
    }
    const mine = chunks.filter((c) => c.document_id === doc.id)
    const local = await extractPages(new Uint8Array(readFileSync(path.join(SAMPLES, name))), noOcr)

    let covered = 0
    let minCov = 1
    for (const { page, markdown } of local.pages) {
      const onPage = mine.filter((c) => c.page === page).map((c) => c.content)
      if (onPage.length === 0) {
        problems.push(`${name} p.${page}: has text but no chunks`)
        minCov = 0
        continue
      }
      covered++
      const cov = wordCoverage(markdown, onPage)
      minCov = Math.min(minCov, cov)
      if (cov < MIN_WORD_COVERAGE) {
        problems.push(`${name} p.${page}: only ${(cov * 100).toFixed(1)}% of the page's words are in its chunks`)
      }
    }

    for (const p of indexProblems(mine.map((c) => c.chunk_index))) problems.push(`${name}: chunk_index ${p}`)
    for (const c of mine) {
      const p = sentenceProblem(c.sentences, c.content)
      if (p) problems.push(`${name} p.${c.page} chunk ${c.chunk_index}: ${p}. Run npm run reset.`)
    }
    const sentences = mine.flatMap((c) => c.sentences ?? [])
    const badDims = mine.filter((c) => c.dims !== DIMS).length
    if (badDims) problems.push(`${name}: ${badDims} chunks without a ${DIMS}-dim embedding`)
    const lastPage = Math.max(0, ...mine.map((c) => c.page))
    if (lastPage > local.totalPages) problems.push(`${name}: a chunk claims p.${lastPage}, the file has ${local.totalPages} pages`)
    if (doc.page_count !== local.totalPages) {
      problems.push(`${name}: stored page count is ${doc.page_count}, the file has ${local.totalPages}`)
    }

    out.push([
      name,
      String(local.totalPages),
      String(local.pages.length),
      String(covered),
      `${(minCov * 100).toFixed(1)}%`,
      String(mine.length),
      String(lastPage),
      `${sentences.filter((s) => s.rects.length > 0).length}/${sentences.length}`,
    ])
  }

  console.log('1. structural coverage (stored chunks vs the PDF, page by page)\n')
  table(out)
  console.log(problems.length ? `\n${problems.map((p) => `FAIL  ${p}`).join('\n')}` : '\nevery page with text is fully in the index')

  // ---- 2. positional ----
  const rows = JSON.parse(readFileSync(QUESTIONS, 'utf8')) as Row[]
  const results = [[' #', 'file', 'position', 'pages', 'result', 'question']]
  const misses: string[] = []
  let hits = 0
  for (const [i, row] of rows.entries()) {
    const prepared = await prepare([row.question])
    const sources = prepared?.sources ?? []
    // the retrieved chunk is the stored one on that page whose text went into the prompt
    const hit = sources.find(
      (s) =>
        s.filename === row.expectFile &&
        row.expectPages.includes(s.page) &&
        chunks.some(
          (c) =>
            c.document_id === s.documentId &&
            c.page === s.page &&
            snippetOf(c.content) === s.snippet &&
            contains(c.content, row.mustAppearInSource),
        ),
    )
    if (hit) hits++
    else {
      const got = sources.map((s) => `${s.filename === row.expectFile ? '' : 'other file '}p.${s.page}`).join(', ')
      misses.push(`#${i + 1} wanted "${row.mustAppearInSource}" on p.${row.expectPages.join('/')}, got: ${got || 'nothing'}`)
    }
    results.push([
      String(i + 1).padStart(2),
      row.expectFile,
      row.position,
      row.expectPages.join(','),
      hit ? `pass (rank ${hit.n})` : 'FAIL',
      row.question,
    ])
  }

  console.log('\n2. positional retrieval (questions spread over each file, embeddings only)\n')
  table(results)
  if (misses.length) console.log(`\n${misses.map((m) => `FAIL  ${m}`).join('\n')}`)

  const rate = rows.length ? hits / rows.length : 0
  console.log(`\nstructural   ${problems.length ? `${problems.length} problem${problems.length === 1 ? '' : 's'}` : 'ok'}`)
  console.log(`positional   ${hits}/${rows.length} (${Math.round(rate * 100)}%), need ${MIN_HIT_RATE * 100}%`)
  if (problems.length || rate < MIN_HIT_RATE) process.exit(1)
}

main().catch((e) => {
  console.error(`Coverage check couldn't finish: ${msg(e)}`)
  process.exit(1)
})

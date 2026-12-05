import './env'
import { readFileSync, writeFileSync } from 'node:fs'
import { splitCitations } from '../lib/citations'
import type { Source } from '../lib/types'

const GOLDEN = 'eval/golden.json'
const PASS_RATE = 0.8

type Row = {
  question: string
  expectFile: string
  expectPages: number[] // any-of; empty means pages not checked yet, any page of the file counts
  mustInclude: string[]
  answerable: boolean
  history?: string[] // earlier questions in the same chat, for follow-up rows
  strictPages?: boolean // every cited page must be an expected one, not just one of them
  verified?: boolean
  note?: string
}

type Result = {
  row: Row
  retrieval: boolean | null // null when it doesn't apply
  answer: boolean | null
  detail: string
}

function msg(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}

// "400,000 IU" and "400000  iu" should compare equal
function normalise(s: string) {
  return s
    .toLowerCase()
    .replace(/(\d),(?=\d{3}(\D|$))/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/ %/g, '%')
    .trim()
}

function onExpectedPage(row: Row, s: Source) {
  return s.filename === row.expectFile && (row.expectPages.length === 0 || row.expectPages.includes(s.page))
}

// same marker parsing as the UI, so [1, 2] counts too
function citedSources(text: string, sources: Source[]) {
  return splitCitations(text, sources).flatMap((p) => (p.type === 'cite' ? [p.source] : []))
}

function parseArgs(argv: string[]) {
  let retrievalOnly = false
  let dump: string | null = null
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--retrieval-only') retrievalOnly = true
    else if (argv[i] === '--dump') {
      dump = argv[++i]
      if (!dump || dump.startsWith('--')) throw new Error('--dump needs a file path')
    } else {
      throw new Error(`unknown argument: ${argv[i]}\nusage: npm run eval -- [--retrieval-only] [--dump <file>]`)
    }
  }
  return { retrievalOnly, dump }
}

function loadGolden(): Row[] {
  let rows: unknown
  try {
    rows = JSON.parse(readFileSync(GOLDEN, 'utf8'))
  } catch (e) {
    throw new Error(`can't read ${GOLDEN}: ${msg(e)}`)
  }
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${GOLDEN} has no rows`)
  rows.forEach((r, i) => {
    const ok =
      r && typeof r.question === 'string' && typeof r.expectFile === 'string' &&
      Array.isArray(r.expectPages) && Array.isArray(r.mustInclude) && typeof r.answerable === 'boolean'
    if (!ok) throw new Error(`${GOLDEN} row ${i + 1} is malformed`)
  })
  return rows as Row[]
}

function mark(v: boolean | null) {
  return v === null ? '-' : v ? 'ok' : 'FAIL'
}

function pct(n: number, d: number) {
  return d === 0 ? 'n/a' : `${n}/${d} (${Math.round((100 * n) / d)}%)`
}

async function main() {
  const { retrievalOnly, dump } = parseArgs(process.argv.slice(2))
  const golden = loadGolden()
  if (!process.env.OPEN_AI_KEY) throw new Error('OPEN_AI_KEY is not set')

  const { generateText } = await import('ai')
  const { openai, CHAT_MODEL } = await import('../lib/openai')
  const { NOT_FOUND } = await import('../lib/types')
  const { prepare } = await import('../lib/rag')
  const { isNotFound } = await import('../lib/citations')
  const { listDocuments } = await import('../lib/documents')

  const ingested = new Set((await listDocuments()).filter((d) => d.status === 'ready').map((d) => d.filename))
  const rows = golden.filter((r) => ingested.has(r.expectFile))
  const missing = [...new Set(golden.filter((r) => !ingested.has(r.expectFile)).map((r) => r.expectFile))]
  for (const file of missing) {
    const n = golden.filter((r) => r.expectFile === file).length
    console.log(`skipping ${n} row${n === 1 ? '' : 's'}: ${file} isn't ingested`)
  }
  if (rows.length === 0) throw new Error('no golden rows to run: none of the sample PDFs are ingested (npm run reset)')

  const unverified = rows.filter((r) => r.answerable && r.expectPages.length === 0).length
  if (unverified) console.log(`${unverified} row${unverified === 1 ? ' has' : 's have'} no checked pages yet; any page of the file counts`)
  console.log(retrievalOnly ? 'retrieval only, no model calls\n' : `model ${CHAT_MODEL}\n`)

  const results: Result[] = []
  const dumped: Record<string, unknown>[] = []

  for (const row of rows) {
    try {
      const questions = [...(row.history ?? []), row.question]
      const prepared = await prepare(questions)
      const sources = prepared?.sources ?? []
      const retrieval = row.answerable ? sources.some((s) => onExpectedPage(row, s)) : null
      if (dump) {
        dumped.push({
          question: row.question,
          answerable: row.answerable,
          mustInclude: row.mustInclude,
          instructions: prepared?.instructions ?? null,
          context: prepared?.context ?? null,
        })
      }
      if (retrievalOnly) {
        results.push({ row, retrieval, answer: null, detail: '' })
        continue
      }

      // keep in step with app/api/chat/route.ts
      let text = NOT_FOUND
      if (prepared) {
        // instructions already carry the sources block
        const out = await generateText({
          model: openai.chat(CHAT_MODEL),
          instructions: prepared.instructions,
          messages: questions.map((content) => ({ role: 'user' as const, content })),
          temperature: 0,
          maxOutputTokens: 1500,
        })
        text = out.text
      }
      if (dump) dumped[dumped.length - 1].answer = text

      if (!row.answerable) {
        const refused = isNotFound(text)
        results.push({ row, retrieval, answer: refused, detail: refused ? '' : 'answered instead of refusing' })
        continue
      }
      const norm = normalise(text)
      const lacking = row.mustInclude.filter((m) => !norm.includes(normalise(m)))
      const allCited = citedSources(text, sources)
      const cited = allCited.some((s) => onExpectedPage(row, s))
      const stray = row.strictPages ? allCited.filter((s) => !onExpectedPage(row, s)) : []
      const detail = [
        isNotFound(text) ? 'refused' : lacking.length ? `missing ${lacking.map((m) => `"${m}"`).join(', ')}` : '',
        !isNotFound(text) && !cited ? 'no citation to an expected page' : '',
        stray.length ? `cites p. ${[...new Set(stray.map((s) => s.page))].join(', ')}, which doesn't state the answer` : '',
      ].filter(Boolean).join('; ')
      results.push({ row, retrieval, answer: lacking.length === 0 && cited && stray.length === 0, detail })
    } catch (e) {
      // one bad row shouldn't hide the rest
      results.push({ row, retrieval: row.answerable ? false : null, answer: retrievalOnly ? null : false, detail: `error: ${msg(e).split('\n')[0]}` })
    }
  }

  console.log(` #  ${'retrieval'.padEnd(10)}${'answer'.padEnd(8)}question`)
  results.forEach((r, i) => {
    const q = r.row.question.length > 60 ? `${r.row.question.slice(0, 57)}...` : r.row.question
    const kind = r.row.answerable ? '' : ' (unanswerable)'
    console.log(`${String(i + 1).padStart(2)}  ${mark(r.retrieval).padEnd(10)}${mark(r.answer).padEnd(8)}${q}${kind}`)
    if (r.detail) console.log(`${' '.repeat(22)}-> ${r.detail}`)
  })

  const answerable = results.filter((r) => r.row.answerable)
  const refusals = results.filter((r) => !r.row.answerable)
  const hits = answerable.filter((r) => r.retrieval).length
  console.log(`\nretrieval hit     ${pct(hits, answerable.length)}`)

  let passed = hits
  let total = answerable.length
  if (!retrievalOnly) {
    passed = results.filter((r) => r.answer).length
    total = results.length
    console.log(`answer check      ${pct(answerable.filter((r) => r.answer).length, answerable.length)}`)
    console.log(`refusal accuracy  ${pct(refusals.filter((r) => r.answer).length, refusals.length)}`)
    console.log(`overall           ${pct(passed, total)}`)
  }

  if (dump) {
    writeFileSync(dump, JSON.stringify(dumped, null, 2))
    console.log(`\nwrote ${dumped.length} prompts to ${dump}`)
  }

  if (total === 0 || passed / total < PASS_RATE) {
    console.error(`\nbelow the ${PASS_RATE * 100}% pass bar`)
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(msg(e))
  process.exit(1)
})

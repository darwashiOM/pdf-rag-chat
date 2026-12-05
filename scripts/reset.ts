import './env'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const SAMPLES = 'samples'

function msg(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}

async function main() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not set')
  if (!process.env.OPEN_AI_KEY) throw new Error('OPEN_AI_KEY is not set')

  // read and check the samples before wiping anything
  const names = readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith('.pdf')).sort()
  if (names.length === 0) throw new Error(`no PDFs in ${SAMPLES}/, nothing to seed`)
  const files = names.map((name) => ({ name, data: readFileSync(path.join(SAMPLES, name)) }))
  const bad = files.filter((f) => f.data.subarray(0, 5).toString('latin1') !== '%PDF-')
  if (bad.length) {
    throw new Error(`not a PDF (bad download?): ${bad.map((f) => f.name).join(', ')}. Nothing was deleted.`)
  }

  const { put } = await import('@vercel/blob')
  const { listDocuments, deleteDocument } = await import('../lib/documents')
  const { ingestDocument } = await import('../lib/ingest')
  const { clearStarterAnswers, seedStarters } = await import('../lib/starter-answers')

  // stored answers cite the documents about to go, so they go first
  await clearStarterAnswers()
  const existing = await listDocuments()
  for (const doc of existing) await deleteDocument(doc.id)
  console.log(`deleted ${existing.length} document${existing.length === 1 ? '' : 's'}`)

  let failed = 0
  for (const { name, data } of files) {
    try {
      const blob = await put(name, data, {
        access: 'public',
        addRandomSuffix: true,
        contentType: 'application/pdf',
      })
      const r = await ingestDocument({ url: blob.url, filename: name })
      const skipped = r.skipped ? `, ${r.skipped} skipped` : ''
      console.log(`ok    ${name}: ${r.pages} pages, ${r.chunks} chunks${skipped}`)
    } catch (e) {
      failed++
      console.error(`FAIL  ${name}: ${msg(e)}`)
    }
  }

  if (failed) {
    // don't leave failed rows sitting in the seeded library
    const leftovers = (await listDocuments()).filter((d) => d.status !== 'ready')
    for (const doc of leftovers) await deleteDocument(doc.id).catch(() => {})
    throw new Error(`${failed} of ${files.length} samples failed to ingest`)
  }
  console.log(`seeded ${files.length} sample${files.length === 1 ? '' : 's'}`)

  const starters = await seedStarters()
  console.log(`stored ${starters.length} starter answer${starters.length === 1 ? '' : 's'}`)
}

main().catch((e) => {
  console.error(msg(e))
  process.exit(1)
})

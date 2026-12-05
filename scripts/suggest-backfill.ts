import './env'

// one-off: uploads from before suggested questions existed get theirs. one model call each
async function main() {
  if (!process.env.OPEN_AI_KEY) throw new Error('OPEN_AI_KEY is not set')
  const { sql } = await import('../lib/db')
  const { suggestQuestions } = await import('../lib/suggest')

  const docs = (await sql`
    select id, filename from documents
    where session_id is not null and status = 'ready' and suggested_questions is null
    order by created_at
  `) as { id: string; filename: string }[]
  console.log(`${docs.length} to fill`)

  for (const { id, filename } of docs) {
    const chunks = (await sql`
      select content from chunks where document_id = ${id} order by page, chunk_index
    `) as { content: string }[]
    const questions = await suggestQuestions(filename, chunks.map((c) => c.content))
    if (!questions) {
      console.log(`${filename}: nothing usable, left empty`)
      continue
    }
    await sql`update documents set suggested_questions = ${JSON.stringify(questions)}::jsonb where id = ${id}`
    console.log(`${filename}:`)
    for (const q of questions) console.log(`  ${q}`)
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})

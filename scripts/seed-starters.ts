import './env'

async function main() {
  if (!process.env.OPEN_AI_KEY) throw new Error('OPEN_AI_KEY is not set')

  const { seedStarters } = await import('../lib/starter-answers')
  const { splitCitations } = await import('../lib/citations')

  const stored = await seedStarters()
  for (const s of stored) {
    const cited = splitCitations(s.answer, s.sources).flatMap((p) =>
      p.type === 'cite' ? [`${p.source.filename} p. ${p.source.page}`] : [],
    )
    console.log(`Q: ${s.question}\nA: ${s.answer}\n   cites ${[...new Set(cited)].join(', ')}\n`)
  }
  console.log(`stored ${stored.length} starter answer${stored.length === 1 ? '' : 's'}`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})

import { generateText } from 'ai'
import { sql } from './db'
import { CHAT_MODEL, openai } from './openai'
import { prepare } from './rag'
import { STARTERS, freshStarters, storableProblem, type StoredStarter } from './starters'

type SampleDoc = { id: string; filename: string }

async function readySamples(): Promise<SampleDoc[]> {
  return (await sql`
    select id, filename from documents where session_id is null and status = 'ready'
  `) as SampleDoc[]
}

// the stored answers that are still good to show
export async function listStarterAnswers(): Promise<StoredStarter[]> {
  const [rows, samples] = await Promise.all([
    sql`select question, answer, sources from starter_answers`,
    readySamples(),
  ])
  return freshStarters(rows as StoredStarter[], samples)
}

export async function clearStarterAnswers(): Promise<void> {
  await sql`delete from starter_answers`
}

// keep in step with app/api/chat/route.ts. no session, so only the shared samples are searched
async function answer(question: string): Promise<StoredStarter | null> {
  const prepared = await prepare([question], null)
  if (!prepared) return null
  const out = await generateText({
    model: openai.chat(CHAT_MODEL),
    instructions: prepared.instructions,
    messages: [{ role: 'user', content: question }],
    temperature: 0,
    maxOutputTokens: 1500,
  })
  return { question, answer: out.text, sources: prepared.sources }
}

// answers every starter and stores them. all or nothing: one starter that can't be
// answered with a citation throws before anything is written
export async function seedStarters(): Promise<StoredStarter[]> {
  const ready = new Set((await readySamples()).map((d) => d.filename))
  const missing = [...new Set(STARTERS.map((s) => s.file).filter((f) => !ready.has(f)))]
  if (missing.length) throw new Error(`sample not ingested: ${missing.join(', ')} (npm run reset)`)

  const answers: StoredStarter[] = []
  for (const { question, file } of STARTERS) {
    const result = await answer(question)
    const problem = result ? storableProblem(file, result.answer, result.sources) : 'nothing was retrieved'
    if (!result || problem) {
      const got = result ? `\n  got: ${result.answer}` : ''
      throw new Error(`can't store "${question}": ${problem}. Nothing was stored.${got}`)
    }
    answers.push(result)
  }

  for (const a of answers) {
    await sql`
      insert into starter_answers (question, answer, sources)
      values (${a.question}, ${a.answer}, ${JSON.stringify(a.sources)}::jsonb)
      on conflict (question) do update
        set answer = excluded.answer, sources = excluded.sources, created_at = now()
    `
  }
  // answers to questions that aren't starters any more
  await sql`delete from starter_answers where not (question = any(${answers.map((a) => a.question)}))`
  return answers
}

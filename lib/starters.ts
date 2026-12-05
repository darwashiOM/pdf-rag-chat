import { isNotFound, splitCitations } from './citations'
import type { Source } from './types'

// no server imports in here: the chat UI reads this list too

// questions about the shared samples, answered ahead of time (npm run seed)
export const STARTERS: { question: string; file: string }[] = [
  {
    question: 'What ceftriaxone dose does CDC recommend for uncomplicated gonorrhea?',
    file: 'cdc-gonorrhea-treatment-2020.pdf',
  },
  {
    question: 'What two vitamin D doses did the COVIT-TRIAL compare?',
    file: 'vitamin-d-covid-trial.pdf',
  },
  {
    question: "What does CDC recommend when ceftriaxone can't be used?",
    file: 'cdc-gonorrhea-treatment-2020.pdf',
  },
]

// last resort, for when the documents in the list don't bring three questions of their own
export const GENERIC = [
  'What are the main recommendations?',
  'What treatment and dose are recommended, and for whom?',
  "What alternatives are given when the first choice can't be used?",
]

type Listed = { filename: string; sample: boolean; status: string; createdAt: string; suggestedQuestions?: string[] }

// always three cards: the visitor's own uploads first (newest first, one question from each
// before a second from any), then the samples' curated questions, then the generic ones
export function pickStarters(docs: Listed[]): string[] {
  const ready = docs.filter((d) => d.status === 'ready')
  const own = ready
    .filter((d) => !d.sample)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((d) => d.suggestedQuestions ?? [])
  const rounds = Math.max(0, ...own.map((q) => q.length))
  const generated = Array.from({ length: rounds }, (_, i) => own.flatMap((q) => q.slice(i, i + 1))).flat()

  const samples = new Set(ready.filter((d) => d.sample).map((d) => d.filename))
  const curated = STARTERS.filter((s) => samples.has(s.file)).map((s) => s.question)

  return [...new Set([...generated, ...curated, ...GENERIC])].slice(0, 3)
}

export type StoredStarter = { question: string; answer: string; sources: Source[] }

// why this answer can't be stored, or null if it can. a starter has to be answerable
export function storableProblem(file: string, answer: string, sources: Source[]): string | null {
  if (!answer.trim()) return 'the answer is empty'
  if (isNotFound(answer)) return 'the answer is the not-found sentence'
  const cited = splitCitations(answer, sources).flatMap((p) => (p.type === 'cite' ? [p.source] : []))
  if (cited.length === 0) return 'the answer has no valid citation'
  if (!cited.some((s) => s.filename === file)) return `the answer doesn't cite ${file}`
  return null
}

// stored sources carry document ids that die on a re-ingest. keep only answers whose
// sample is ready and whose sources all still point at a ready sample
export function freshStarters(
  rows: StoredStarter[],
  readySamples: { id: string; filename: string }[],
): StoredStarter[] {
  const ids = new Set(readySamples.map((d) => d.id))
  const files = new Set(readySamples.map((d) => d.filename))
  const byQuestion = new Map(rows.map((r) => [r.question, r]))

  return STARTERS.flatMap(({ question, file }) => {
    const row = byQuestion.get(question)
    if (!row || !files.has(file)) return []
    if (!Array.isArray(row.sources) || row.sources.length === 0) return []
    if (!row.sources.every((s) => ids.has(s.documentId))) return []
    return [{ question, answer: row.answer, sources: row.sources }]
  })
}

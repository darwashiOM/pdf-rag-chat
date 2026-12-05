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

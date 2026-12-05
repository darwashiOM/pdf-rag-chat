'use client'

import { useEffect, useState } from 'react'
import type { StoredStarter } from '@/lib/starters'
import type { Source } from '@/lib/types'

function isSource(v: unknown): v is Source {
  const s = v as Partial<Source> | null
  return (
    !!s &&
    typeof s.n === 'number' &&
    typeof s.chunkId === 'string' &&
    typeof s.documentId === 'string' &&
    typeof s.filename === 'string' &&
    typeof s.page === 'number' &&
    typeof s.url === 'string' &&
    typeof s.snippet === 'string'
  )
}

// a stored answer that opens with a stray label line ("Instruction: no") is a bad seed; ask live instead
const LEAKED = /^\s*\w+:[^\n]{0,20}\n/

function parse(body: unknown): StoredStarter[] {
  const list = (body as { starters?: unknown } | null)?.starters
  if (!Array.isArray(list)) return []
  return list.filter(
    (s): s is StoredStarter =>
      !!s &&
      typeof s.question === 'string' &&
      typeof s.answer === 'string' &&
      s.answer.trim() !== '' &&
      !LEAKED.test(s.answer) &&
      Array.isArray(s.sources) &&
      s.sources.every(isSource),
  )
}

// one fetch per page load, shared by every chat. a failure is forgotten so the next chat tries again
let pending: Promise<StoredStarter[]> | null = null

function load(): Promise<StoredStarter[]> {
  pending ??= fetch('/api/starters')
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then(parse)
    .catch(() => {
      pending = null
      return []
    })
  return pending
}

// answers written ahead of time, by question. empty until they arrive, and stays empty if they never do
export function useStarterAnswers(): Map<string, StoredStarter> {
  const [answers, setAnswers] = useState<Map<string, StoredStarter>>(() => new Map())
  useEffect(() => {
    let live = true
    void load().then((list) => {
      if (live && list.length > 0) setAnswers(new Map(list.map((s) => [s.question, s])))
    })
    return () => {
      live = false
    }
  }, [])
  return answers
}

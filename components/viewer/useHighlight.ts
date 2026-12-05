'use client'

import { useEffect, useState } from 'react'
import type { Highlight, Rect } from '@/lib/types'

export type Cite = { chunkId: string; n: number; claim: string }

const unit = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number) => Math.min(1, Math.max(0, v))

function parse(body: unknown): Highlight | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (!Number.isInteger(b.page) || (b.page as number) < 1) return null
  const rects: Rect[] = []
  for (const r of Array.isArray(b.rects) ? (b.rects as Partial<Rect>[]) : []) {
    if (!r || !unit(r.x) || !unit(r.y) || !unit(r.w) || !unit(r.h)) continue
    const x = clamp(r.x)
    const y = clamp(r.y)
    const w = Math.min(r.w, 1 - x)
    const h = Math.min(r.h, 1 - y)
    if (w > 0 && h > 0) rects.push({ x, y, w, h })
  }
  return {
    page: b.page as number,
    rects,
    sentence: typeof b.sentence === 'string' ? b.sentence.trim() : '',
    confidence: b.confidence === 'high' ? 'high' : 'low',
    fallback: b.fallback === true,
  }
}

// Where the cited sentence sits on its page. hl is null while loading, and for good if the lookup
// fails: the page still opens, just without a highlight. pending tells the two apart.
export function useHighlight<T extends { cite?: Cite }>(target: T): { hl: Highlight | null; pending: boolean } {
  const [got, setGot] = useState<{ target: T; data: Highlight | null } | null>(null)

  useEffect(() => {
    const cite = target.cite
    // chats saved before highlighting have no chunk id to look up
    if (!cite?.chunkId) return
    // a click on another citation aborts this one, so a slow answer can't land on the wrong page
    const ctrl = new AbortController()
    fetch('/api/highlight', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chunkId: cite.chunkId, claim: cite.claim.slice(0, 1000) }),
      signal: ctrl.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!ctrl.signal.aborted) setGot({ target, data: parse(body) })
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setGot({ target, data: null })
      })
    return () => ctrl.abort()
  }, [target])

  const settled = got?.target === target
  return { hl: settled ? got.data : null, pending: !settled && !!target.cite?.chunkId }
}

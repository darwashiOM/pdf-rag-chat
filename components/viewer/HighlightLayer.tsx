'use client'

import { useEffect, useRef } from 'react'
import type { Rect } from '@/lib/types'

type Props = {
  rects: Rect[]
  // whole passage instead of one sentence: drawn lighter
  fallback: boolean
  pulse: boolean
  // rendered page width; a change means zoom or resize, so the mark needs finding again
  width: number
}

const pct = (v: number) => `${v * 100}%`

// Sits on the react-pdf page and draws the cited sentence from saved positions, in percentages
// so it follows zoom and resize.
export default function HighlightLayer({ rects, fallback, pulse, width }: Props) {
  const firstRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const el = firstRef.current
    const scroller = el?.closest<HTMLElement>('[data-viewer-scroll]')
    if (!el || !scroller) return
    const a = el.getBoundingClientRect()
    const b = scroller.getBoundingClientRect()
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // scroll the viewer itself; scrollIntoView would also drag the app shell around
    scroller.scrollTo({
      top: scroller.scrollTop + a.top + a.height / 2 - (b.top + b.height / 2),
      left:
        a.width > b.width - 32
          ? scroller.scrollLeft + a.left - b.left - 16
          : scroller.scrollLeft + a.left + a.width / 2 - (b.left + b.width / 2),
      behavior: calm ? 'auto' : 'smooth',
    })
  }, [rects, width])

  return (
    <>
      {/* blend as one group so overlapping line boxes don't darken each other */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 z-10 h-full mix-blend-multiply"
        style={{ width }}
      >
        {rects.map((r, i) => (
          <span
            key={i}
            ref={i === 0 ? firstRef : undefined}
            // hook for the e2e tests
            data-highlight
            className={`absolute rounded-sm ${
              fallback
                ? 'bg-highlight-soft/80'
                : `bg-highlight-soft shadow-[0_0_0_2px_var(--color-highlight-soft)] ${pulse ? 'animate-glow' : ''}`
            }`}
            style={{ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) }}
          />
        ))}
      </div>
      {/* unblended coral underline: multiply alone goes grey on tinted boxes and is faint at 1x */}
      {!fallback && (
        <div aria-hidden="true" className="pointer-events-none absolute top-0 left-0 z-10 h-full" style={{ width }}>
          {rects.map((r, i) => (
            <span
              key={i}
              className="absolute h-[1.5px] rounded-full bg-highlight"
              style={{ left: pct(r.x), top: `calc(${pct(r.y + r.h)} + 1px)`, width: pct(r.w) }}
            />
          ))}
        </div>
      )}
    </>
  )
}

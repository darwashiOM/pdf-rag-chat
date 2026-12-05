import type { ReactNode } from 'react'

const TONE = {
  // Sample
  tag: 'bg-warm-deep px-2 py-px text-xs text-ink-warm-muted',
  // Page 4, on a tinted card
  page: 'bg-surface px-2.5 py-0.5 text-micro text-ink-muted',
}

export function Pill({ tone = 'tag', title, children }: { tone?: keyof typeof TONE; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={`inline-block rounded-full font-semibold whitespace-nowrap ${TONE[tone]}`}>
      {children}
    </span>
  )
}

// "3 documents ready" with its dot
export function StatusPill({ ok = true, className = '', children }: { ok?: boolean; className?: string; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-[30px] shrink-0 items-center gap-2 rounded-full bg-canvas px-[13px] text-note whitespace-nowrap text-ink-muted ${className}`}
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${ok ? 'bg-ok' : 'bg-ink-subtle/50'}`} />
      {children}
    </span>
  )
}

// citation number: a button in answers, a span in the viewer note. active = the one the viewer is showing
export function citeClass(active: boolean): string {
  return `relative inline-flex h-6 min-w-[26px] items-center justify-center rounded-full px-[7px] text-micro leading-none font-bold transition-[background-color,translate] duration-150 ease-soft md:h-[22px] md:min-w-[23px] ${
    active ? 'bg-highlight text-ink' : 'bg-accent-soft text-accent-strong'
  }`
}

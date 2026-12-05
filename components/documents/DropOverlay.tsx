'use client'

import { createPortal } from 'react-dom'

// over = files we can take, reject = nothing in the drag is a PDF, dropped = the short confirm
export type DragPhase = 'idle' | 'over' | 'reject' | 'dropped'

const SHEET =
  'absolute top-0 left-1/2 h-[74px] w-[58px] rounded-[9px] border-2 bg-surface before:absolute before:inset-x-2.5 before:top-4 before:h-[3px] before:rounded-sm before:bg-accent-line before:shadow-[0_10px_0_var(--color-accent-line),0_20px_0_var(--color-accent-line)]'

// where a sheet sits per phase: falling, held back, or landed in the tray
const POSE = {
  over: 'border-accent animate-fall motion-reduce:translate-y-5',
  reject: 'border-danger -translate-y-1.5 opacity-70',
  dropped: 'border-accent translate-y-[34px]',
}

const COPY = {
  over: ['Drop your PDFs here', "They'll be ready to ask about in a moment."],
  reject: ["That's not a PDF", 'Only PDF files can be uploaded.'],
}

// whole-page cover while a file is dragged over the window. Portals to <body> since it's rendered from the sidebar.
export default function DropOverlay({ phase, count }: { phase: DragPhase; count: number }) {
  if (phase === 'idle') return null
  const reject = phase === 'reject'
  const dropped = phase === 'dropped'
  const [title, sub] = dropped
    ? count === 1
      ? ['Adding your PDF', 'Find it under Documents.']
      : [`Adding ${count} PDFs`, 'Find them under Documents.']
    : COPY[phase]

  return createPortal(
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-1.5 z-[60] grid place-items-center rounded-[34px] bg-canvas/93 ${
        dropped ? 'animate-veil-out' : 'animate-veil-in'
      }`}
    >
      <svg className="absolute inset-0 size-full overflow-visible">
        <rect
          x="1.5"
          y="1.5"
          rx="33"
          ry="33"
          style={{ width: 'calc(100% - 3px)', height: 'calc(100% - 3px)' }}
          className={`fill-none transition-[stroke] duration-200 [stroke-linecap:round] [stroke-width:2.5] ${
            // the dashes close into a solid line once the files have landed
            dropped ? 'stroke-accent' : reject ? 'stroke-danger [stroke-dasharray:14_12]' : 'animate-march stroke-accent [stroke-dasharray:14_12]'
          }`}
        />
      </svg>
      <div className="relative px-6 text-center">
        <div className="relative mx-auto mb-[22px] h-28 w-[132px]">
          <span className={`${SHEET} ${POSE[phase]} -ml-[29px]`} />
          <span className={`${SHEET} ${POSE[phase]} -ml-1.5 rotate-[8deg] [animation-delay:0.28s]`} />
          <span
            className={`absolute inset-x-0 bottom-0 grid h-[42px] place-items-center rounded-[12px_12px_22px_22px] text-on-accent transition-colors duration-200 ${
              reject ? 'bg-danger' : 'bg-accent'
            }`}
          >
            {dropped && (
              <svg viewBox="0 0 18 18" className="size-[22px] animate-pop" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 9.5l3.2 3.2L14 5.8" />
              </svg>
            )}
          </span>
        </div>
        <p className={`text-[26px] leading-tight font-bold tracking-[-0.018em] ${reject ? 'text-danger' : ''}`}>{title}</p>
        <p className="mt-1.5 text-body text-ink-muted">{sub}</p>
      </div>
    </div>,
    document.body,
  )
}

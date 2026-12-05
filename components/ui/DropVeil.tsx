'use client'

import { createPortal } from 'react-dom'

const SHEET =
  'absolute top-0 left-1/2 h-[74px] w-[58px] rounded-[9px] border-2 border-accent bg-surface animate-fall motion-reduce:translate-y-5 before:absolute before:inset-x-2.5 before:top-4 before:h-[3px] before:rounded-sm before:bg-accent-line before:shadow-[0_10px_0_var(--color-accent-line),0_20px_0_var(--color-accent-line)]'

// whole-page "drop your PDFs" cover. Portals to <body> so it can be rendered from inside the sidebar.
export default function DropVeil({ show }: { show: boolean }) {
  if (!show) return null
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-1.5 z-[60] grid animate-veil-in place-items-center rounded-[34px] bg-canvas/93"
    >
      <svg className="absolute inset-0 size-full overflow-visible">
        <rect
          x="1.5"
          y="1.5"
          rx="33"
          ry="33"
          style={{ width: 'calc(100% - 3px)', height: 'calc(100% - 3px)' }}
          className="animate-march fill-none stroke-accent [stroke-dasharray:14_12] [stroke-linecap:round] [stroke-width:2.5]"
        />
      </svg>
      <div className="relative px-6 text-center">
        <div className="relative mx-auto mb-[22px] h-28 w-[132px]">
          <span className={`${SHEET} -ml-[29px]`} />
          <span className={`${SHEET} -ml-1.5 rotate-[8deg] [animation-delay:0.28s]`} />
          <span className="absolute inset-x-0 bottom-0 h-[42px] rounded-[12px_12px_22px_22px] bg-accent" />
        </div>
        <p className="text-[26px] leading-tight font-bold tracking-[-0.018em]">Drop your PDFs here</p>
        <p className="mt-1.5 text-body text-ink-muted">They&apos;ll be ready to ask about in a moment.</p>
      </div>
    </div>,
    document.body,
  )
}

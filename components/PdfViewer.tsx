'use client'

import dynamic from 'next/dynamic'
import { useState, type Ref } from 'react'

const PdfViewerInner = dynamic(() => import('./PdfViewerInner'), {
  ssr: false,
  loading: () => (
    <p role="status" className="py-16 text-center text-sm text-ink-3">
      Loading viewer…
    </p>
  ),
})

// a full page squeezed into a phone column is ~5px text, so let people blow it up
const ZOOMS = [1, 1.5, 2, 3]

export type ViewerTarget = { url: string; filename: string; page: number }

type Props = {
  target: ViewerTarget
  modal: boolean
  onClose: () => void
  closeRef: Ref<HTMLButtonElement>
}

export default function PdfViewer({ target, modal, onClose, closeRef }: Props) {
  const [page, setPage] = useState(target.page)
  const [numPages, setNumPages] = useState<number | null>(null)
  const [zoom, setZoom] = useState(0)
  const [failed, setFailed] = useState(false)

  // a new citation click hands us a new target object
  const [seen, setSeen] = useState(target)
  if (seen !== target) {
    setSeen(target)
    setPage(target.page)
    setZoom(0)
    if (seen.url !== target.url) {
      setNumPages(null)
      setFailed(false)
    }
  }

  const current = numPages ? Math.min(Math.max(1, page), numPages) : Math.max(1, page)
  const originalHref = `${target.url}#page=${current}`
  const atStart = current <= 1
  const atEnd = numPages !== null && current >= numPages

  return (
    <aside
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      aria-label={`${target.filename}, page ${current}`}
      onKeyDown={(e) => {
        if (failed) return
        if (e.key === 'ArrowLeft' && !atStart) setPage(current - 1)
        if (e.key === 'ArrowRight' && !atEnd) setPage(current + 1)
      }}
      className="fixed inset-0 z-50 flex min-w-0 flex-col bg-well md:left-auto md:w-[min(36rem,100vw)] md:border-l md:border-line-strong md:shadow-[-16px_0_40px_-24px_rgba(21,33,43,0.45)] xl:static xl:z-auto xl:w-auto xl:shadow-none"
    >
      <header className="pt-safe shrink-0 border-b border-line bg-surface">
        <div className="px-safe">
          <div className="flex items-center gap-2 py-1.5 pl-4 pr-2">
            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 break-words text-[15px] font-semibold leading-snug text-ink" title={target.filename}>
                {target.filename}
              </h2>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-paper active:bg-well"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5">
                <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
              Close
            </button>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-3 sm:p-4">
        <PdfViewerInner
          key={target.url}
          url={target.url}
          page={current}
          zoom={ZOOMS[zoom]}
          onNumPages={setNumPages}
          onFailed={() => setFailed(true)}
        />
      </div>

      <footer className="pb-safe shrink-0 border-t border-line bg-surface">
        <div className="px-safe">
          <div className="flex items-center gap-1 px-2 py-1.5">
            {!failed && (
              <>
                <nav aria-label="Pages" className="flex items-center">
                  <IconButton label="Previous page" disabled={atStart} onClick={() => setPage(current - 1)}>
                    <path d="M10 3L5 8l5 5" />
                  </IconButton>
                  <p aria-live="polite" className="min-w-[5.5rem] text-center text-sm tabular-nums text-ink-2">
                    Page <span className="font-semibold text-ink">{current}</span>
                    {numPages ? ` of ${numPages}` : ''}
                  </p>
                  <IconButton label="Next page" disabled={atEnd} onClick={() => setPage(current + 1)}>
                    <path d="M6 3l5 5-5 5" />
                  </IconButton>
                </nav>
                <div role="group" aria-label="Zoom" className="flex items-center border-l border-line pl-1">
                  <IconButton label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
                    <path d="M4 8h8" />
                  </IconButton>
                  <IconButton label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}>
                    <path d="M8 4v8M4 8h8" />
                  </IconButton>
                </div>
              </>
            )}
            <a
              href={originalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="relative ml-auto inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-medium text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent sm:px-3"
            >
              {/* no room for the words next to the zoom buttons on a phone */}
              <span className={failed ? '' : 'sr-only sm:not-sr-only'}>Open original</span>
              <span className="sr-only">(opens in a new tab)</span>
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6.5 3.5H3.5v9h9v-3M9 3h4v4M13 3L7.5 8.5" />
              </svg>
            </a>
          </div>
        </div>
      </footer>
    </aside>
  )
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-11 items-center justify-center rounded-md text-ink hover:bg-paper active:bg-well disabled:text-line-strong disabled:hover:bg-transparent"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  )
}

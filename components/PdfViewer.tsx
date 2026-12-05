'use client'

import dynamic from 'next/dynamic'
import { useState, type Ref } from 'react'
import { LeftIcon, MinusIcon, OutIcon, PlusIcon, RightIcon, XIcon } from './icons'
import IconButton from './ui/IconButton'
import { citeClass } from './ui/Pill'
import { SkeletonLine } from './ui/Skeleton'
import PageSkeleton from './viewer/PageSkeleton'
import { useHighlight, type Cite } from './viewer/useHighlight'

const PdfViewerInner = dynamic(() => import('./PdfViewerInner'), {
  ssr: false,
  // same wrapper as the inner viewer, so the sheet doesn't move when it takes over
  loading: () => (
    <div className="mx-auto my-auto w-full max-w-[900px]">
      <PageSkeleton label="Loading viewer" />
    </div>
  ),
})

// a full page squeezed into a phone column is ~5px text, so let people blow it up
const ZOOMS = [1, 1.5, 2, 3]

// cite is set when a citation opened the viewer; without it the page opens plain
export type ViewerTarget = { documentId: string; url: string; filename: string; page: number; cite?: Cite }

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
  // pulse the mark once when it arrives, not every time the reader pages back to it
  const [pulse, setPulse] = useState(false)

  // a new citation click hands us a new target object
  const [seen, setSeen] = useState(target)
  if (seen !== target) {
    setSeen(target)
    setPage(target.page)
    setZoom(0)
    setPulse(false)
    if (seen.url !== target.url) {
      setNumPages(null)
      setFailed(false)
    }
  }

  const { hl, pending: hlPending } = useHighlight(target)
  const [seenHl, setSeenHl] = useState(hl)
  if (seenHl !== hl) {
    setSeenHl(hl)
    if (hl) {
      setPulse(true)
      // the saved position knows the page better than the citation does; don't yank a reader who moved on
      if (page === target.page) setPage(hl.page)
    }
  }

  const current = numPages ? Math.min(Math.max(1, page), numPages) : Math.max(1, page)
  const originalHref = `${target.url}#page=${current}`
  const atStart = current <= 1
  const atEnd = numPages !== null && current >= numPages

  const cite = target.cite
  const onCited = cite !== undefined && current === (hl?.page ?? target.page)
  const marked = onCited && hl !== null && hl.rects.length > 0
  const why = !marked
    ? 'This answer cites this page.'
    : hl.fallback
      ? hl.confidence === 'high'
        ? // the sentence was found but has no saved position (figure or table text)
          "The cited text couldn't be pinpointed on this page. The passage around it is highlighted."
        : 'The highlighted passage is the closest match for this answer.'
      : hl.confidence === 'low'
        ? 'The highlighted sentence is the closest match for this answer.'
        : 'The highlighted sentence is what this answer relies on.'

  const goTo = (p: number) => {
    setPage(p)
    setPulse(false)
  }

  return (
    <aside
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      aria-label={`${target.filename}, page ${current}`}
      onKeyDown={(e) => {
        if (failed) return
        if (e.key === 'ArrowLeft' && !atStart) goTo(current - 1)
        if (e.key === 'ArrowRight' && !atEnd) goTo(current + 1)
      }}
      className="flex h-full min-w-0 flex-col text-ink"
    >
      <header className="pt-safe shrink-0">
        <div className="px-safe">
          <div className="flex items-center gap-1 px-2.5 pt-3.5 pb-1.5 md:gap-2 md:pt-4 md:pr-3.5 md:pb-3 md:pl-6">
            {/* back arrow on the left on a phone, a close x on the right from tablet up */}
            <IconButton
              ref={closeRef}
              label="Close viewer"
              on="warm"
              size="md"
              onClick={onClose}
              className="max-md:text-ink md:order-last"
            >
              <LeftIcon className="size-[21px] md:hidden" />
              <XIcon className="max-md:hidden" />
            </IconButton>
            <div className="min-w-0 flex-1 max-md:px-1">
              <h2 className="truncate text-read leading-tight font-bold md:text-body md:leading-[1.3]" title={target.filename}>
                {target.filename}
              </h2>
              <p className="text-note leading-tight text-ink-warm-muted tabular-nums md:leading-normal">
                Page {current}
                {numPages ? ` of ${numPages}` : ''}
              </p>
            </div>
            {!failed && (
              <div role="group" aria-label="Zoom" className="flex shrink-0 items-center">
                <IconButton label="Zoom out" on="warm" size="md" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
                  <MinusIcon />
                </IconButton>
                <IconButton
                  label="Zoom in"
                  on="warm"
                  size="md"
                  disabled={zoom === ZOOMS.length - 1}
                  onClick={() => setZoom(zoom + 1)}
                >
                  <PlusIcon />
                </IconButton>
              </div>
            )}
          </div>
        </div>
      </header>

      {cite && onCited && !failed && (
        <div className="px-safe shrink-0">
          <div
            aria-live="polite"
            className="mx-4 flex items-start gap-[9px] rounded-row bg-surface px-3.5 py-[9px] text-ui leading-[1.35] text-ink-muted md:mx-6"
          >
            <span className={`${citeClass(true)} shrink-0`}>
              <span className="sr-only">Citation </span>
              {cite.n}
            </span>
            <div className="min-w-0 flex-1 self-center">
              {hlPending ? (
                <>
                  <span className="sr-only">Finding the cited passage.</span>
                  <SkeletonLine width="w-[88%]" />
                  <SkeletonLine className="mt-1 text-note" />
                  <SkeletonLine className="text-note" width="w-[64%]" />
                </>
              ) : (
                <p>{why}</p>
              )}
              {hl?.sentence && (
                <p className="mt-1 line-clamp-3 text-note break-words text-ink-subtle">
                  Cited passage: “{hl.sentence}”
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <div
        data-viewer-scroll
        className="scroll-soft flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain px-4 pt-3 pb-2 md:px-6"
      >
        <PdfViewerInner
          key={target.url}
          url={target.url}
          page={current}
          zoom={ZOOMS[zoom]}
          mark={marked ? { rects: hl.rects, fallback: hl.fallback, pulse } : null}
          onNumPages={setNumPages}
          onFailed={() => setFailed(true)}
        />
      </div>

      <footer className="pb-safe shrink-0">
        <div className="px-safe">
          <div className="flex items-center gap-2 px-3.5 pt-3 pb-3.5 md:pr-4 md:pb-4 md:pl-5">
            {!failed && (
              <nav aria-label="Pages" className="flex items-center gap-2">
                <IconButton label="Previous page" variant="round" disabled={atStart} onClick={() => goTo(current - 1)}>
                  <LeftIcon />
                </IconButton>
                <p aria-live="polite" className="min-w-[86px] text-center whitespace-nowrap text-body font-semibold tabular-nums md:text-ui">
                  Page {current}
                  {numPages ? ` of ${numPages}` : ''}
                </p>
                <IconButton label="Next page" variant="round" disabled={atEnd} onClick={() => goTo(current + 1)}>
                  <RightIcon />
                </IconButton>
              </nav>
            )}
            <a
              href={originalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto inline-flex h-12 min-w-12 shrink-0 items-center justify-center gap-[7px] rounded-full px-3.5 text-body font-semibold text-accent-strong transition-colors duration-150 hover:bg-warm-deep md:h-10 md:text-ui"
            >
              {/* the narrowest phones only have room for the icon */}
              <span className={failed ? '' : 'max-[379px]:sr-only'}>Open original</span>
              <span className="sr-only">(opens in a new tab)</span>
              <OutIcon className="size-4" />
            </a>
          </div>
        </div>
      </footer>
    </aside>
  )
}

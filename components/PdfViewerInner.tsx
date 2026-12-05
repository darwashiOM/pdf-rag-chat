'use client'

import { useEffect, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'
import type { Rect } from '@/lib/types'
import { AlertIcon } from './icons'
import HighlightLayer from './viewer/HighlightLayer'

// has to live in the same module as <Document>, see react-pdf README
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

export type PageMark = { rects: Rect[]; fallback: boolean; pulse: boolean }

type Props = {
  url: string
  page: number
  zoom: number
  // only passed while the cited page is the one showing
  mark: PageMark | null
  onNumPages: (n: number) => void
  onFailed: () => void
}

export default function PdfViewerInner({ url, page, zoom, mark, onNumPages, onFailed }: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      setWidth(Math.floor(entry.contentRect.width))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const failed = (
    <div role="alert" className="flex flex-col items-center rounded-card bg-surface px-6 py-9 text-center">
      <span className="grid size-10 place-items-center rounded-tile bg-danger-soft text-danger">
        <AlertIcon />
      </span>
      <p className="mt-3 text-body font-semibold text-ink">This PDF can&apos;t be shown here.</p>
      <p className="mt-1 max-w-[34ch] text-ui text-ink-muted">
        The document may have been removed, or your browser may not support the built-in viewer.
      </p>
    </div>
  )

  // a blank sheet the size of a letter page, so the pane doesn't jump while pages swap
  const loading = (
    <div
      role="status"
      className="grid aspect-[8.5/11] w-full place-items-center rounded-page bg-surface-raised text-ui text-ink-subtle shadow-page"
    >
      Loading page…
    </div>
  )

  const pageWidth = width * zoom

  return (
    <div ref={boxRef} className="mx-auto my-auto w-full max-w-[900px]">
      {width > 0 && (
        <Document
          file={url}
          suspense={false}
          loading={loading}
          error={failed}
          noData={failed}
          onLoadSuccess={(pdf) => onNumPages(pdf.numPages)}
          // links inside the page shouldn't navigate the app away
          externalLinkTarget="_blank"
          onLoadError={onFailed}
          onSourceError={onFailed}
        >
          <Page
            pageNumber={page}
            width={pageWidth}
            devicePixelRatio={Math.min(2, window.devicePixelRatio || 1)}
            loading={loading}
            error={failed}
            canvasBackground="white"
            // the page div is transparent so the loading sheet and error card keep their own shape
            className="!bg-transparent [&>canvas]:rounded-page [&>canvas]:shadow-page"
          >
            {mark && mark.rects.length > 0 && (
              <HighlightLayer rects={mark.rects} fallback={mark.fallback} pulse={mark.pulse} width={pageWidth} />
            )}
          </Page>
        </Document>
      )}
    </div>
  )
}

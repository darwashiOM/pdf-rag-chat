'use client'

import { useEffect, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

// has to live in the same module as <Document>, see react-pdf README
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

type Props = {
  url: string
  page: number
  zoom: number
  onNumPages: (n: number) => void
  onFailed: () => void
}

export default function PdfViewerInner({ url, page, zoom, onNumPages, onFailed }: Props) {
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
    <ViewerMessage tone="error">
      <p className="font-medium text-ink">This PDF can&apos;t be shown here.</p>
      <p className="mt-1 text-ink-3">
        The document may have been removed, or your browser may not support
        the built-in viewer.
      </p>
    </ViewerMessage>
  )

  const loading = (
    <ViewerMessage tone="loading">
      <p className="text-ink-3">Loading page…</p>
    </ViewerMessage>
  )

  return (
    <div ref={boxRef} className="mx-auto w-full max-w-[900px]">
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
            width={width * zoom}
            devicePixelRatio={Math.min(2, window.devicePixelRatio || 1)}
            loading={loading}
            error={failed}
            className="shadow-[0_1px_2px_rgba(21,33,43,0.12),0_8px_24px_-12px_rgba(21,33,43,0.25)]"
          />
        </Document>
      )}
    </div>
  )
}

function ViewerMessage({
  tone,
  children,
}: {
  tone: 'loading' | 'error'
  children: React.ReactNode
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className="flex min-h-[40dvh] flex-col items-center justify-center rounded-md border border-line bg-surface px-6 py-10 text-center text-sm"
    >
      {children}
    </div>
  )
}

'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Chat from '@/components/Chat'
import DocumentPanel, { readError } from '@/components/DocumentPanel'
import PdfViewer, { type ViewerTarget } from '@/components/PdfViewer'
import type { DocumentRow } from '@/lib/types'

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(query)
      mq.addEventListener('change', notify)
      return () => mq.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

type LoadResult = { list: DocumentRow[] } | { error: string }

async function loadDocs(): Promise<LoadResult> {
  const fallback = "Couldn't load the document list."
  try {
    const res = await fetch('/api/documents', { cache: 'no-store' })
    if (!res.ok) return { error: await readError(res, fallback) }
    const body: unknown = await res.json()
    const list = Array.isArray(body) ? body : (body as { documents?: unknown } | null)?.documents
    if (!Array.isArray(list)) return { error: fallback }
    return { list: list as DocumentRow[] }
  } catch {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    return { error: offline ? "You're offline. Reconnect to load your documents." : fallback }
  }
}

export default function Home() {
  const [docs, setDocs] = useState<DocumentRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [docsOpen, setDocsOpen] = useState(false)
  const [viewer, setViewer] = useState<ViewerTarget | null>(null)

  // layout is CSS; these only decide which panels count as modal
  const isMd = useMediaQuery('(min-width: 768px)')
  const isXl = useMediaQuery('(min-width: 1280px)')

  const docsButtonRef = useRef<HTMLButtonElement>(null)
  const docsCloseRef = useRef<HTMLButtonElement>(null)
  const viewerCloseRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const apply = useCallback((result: LoadResult) => {
    if ('error' in result) {
      setLoadError(result.error)
      return null
    }
    setDocs(result.list)
    setLoadError(null)
    return result.list
  }, [])

  const refresh = useCallback(async () => apply(await loadDocs()), [apply])

  useEffect(() => {
    let live = true
    void loadDocs().then((result) => {
      if (live) apply(result)
    })
    return () => {
      live = false
    }
  }, [apply])

  // iOS keeps dvh at full height under the keyboard, so size the shell from the visual viewport
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    const sync = () => {
      // pinch zoom also shrinks the visual viewport; leave the layout alone then
      if (Math.abs(vv.scale - 1) > 0.01) return
      root.style.setProperty('--app-h', `${Math.round(vv.height)}px`)
      if (vv.offsetTop > 0) window.scrollTo(0, 0)
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
      root.style.removeProperty('--app-h')
    }
  }, [])

  const docsModal = docsOpen && !isMd
  const viewerModal = viewer !== null && !isXl

  const closeDocs = useCallback(() => {
    setDocsOpen(false)
    docsButtonRef.current?.focus()
  }, [])

  const closeViewer = useCallback(() => {
    setViewer(null)
    const el = returnFocus.current
    returnFocus.current = null
    // wait for inert to lift before focusing what's underneath
    requestAnimationFrame(() => {
      if (el?.isConnected) el.focus()
    })
  }, [])

  const openViewer = useCallback((target: ViewerTarget) => {
    if (!returnFocus.current) returnFocus.current = document.activeElement as HTMLElement | null
    setDocsOpen(false)
    setViewer(target)
    // the viewer column narrows the chat, which can push the clicked citation out of view
    requestAnimationFrame(() => returnFocus.current?.scrollIntoView({ block: 'nearest' }))
  }, [])

  useEffect(() => {
    if (docsModal) docsCloseRef.current?.focus()
  }, [docsModal])

  useEffect(() => {
    if (viewer) viewerCloseRef.current?.focus()
  }, [viewer])

  useEffect(() => {
    if (!viewer && !docsModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (viewer) closeViewer()
      else closeDocs()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [viewer, docsModal, closeViewer, closeDocs])

  const readyCount = docs?.filter((d) => d.status === 'ready').length ?? 0
  const processingCount = docs?.filter((d) => d.status === 'processing').length ?? 0
  const totalCount = docs?.length ?? 0
  const docIds = useMemo(() => (docs ? new Set(docs.map((d) => d.id)) : null), [docs])
  const sampleNames = useMemo(
    () => (docs ?? []).filter((d) => d.sample && d.status === 'ready').map((d) => d.filename),
    [docs],
  )

  return (
    <div
      className={`app-shell flex flex-col overflow-hidden bg-paper md:grid md:grid-rows-1 ${
        viewer
          ? 'md:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)_minmax(26rem,40vw)]'
          : 'md:grid-cols-[18rem_minmax(0,1fr)]'
      }`}
    >
      <header inert={docsModal || viewerModal} className="pt-safe shrink-0 border-b border-line bg-surface md:hidden">
        <div className="px-safe">
          <div className="flex items-center gap-2 py-1.5 pl-4 pr-2">
            <p className="min-w-0 flex-1 truncate text-[17px] font-semibold text-ink">PDF Q&amp;A</p>
            <button
              ref={docsButtonRef}
              type="button"
              onClick={() => setDocsOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={docsOpen}
              aria-label={
                docs === null
                  ? 'Documents'
                  : `Documents, ${totalCount} in the list, ${readyCount} ready`
              }
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-[15px] font-medium text-ink active:bg-well"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 text-ink-2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 1.75h5.5L12.5 4.75v9.5h-8.5zM9.25 1.75v3.25h3.25" />
              </svg>
              Documents
              <span
                className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-[13px] font-semibold tabular-nums ${
                  totalCount > 0 ? 'bg-accent text-white' : 'bg-well text-ink-2'
                }`}
              >
                {docs === null ? '…' : totalCount}
              </span>
            </button>
          </div>
        </div>
      </header>

      <aside
        role={docsModal ? 'dialog' : undefined}
        aria-modal={docsModal || undefined}
        aria-label="Documents"
        inert={viewerModal}
        className={`fixed inset-0 z-40 bg-surface transition-[transform,visibility] duration-200 ease-out md:visible md:static md:z-auto md:translate-y-0 md:border-r md:border-line md:transition-none ${
          docsOpen ? 'visible translate-y-0' : 'invisible translate-y-6'
        }`}
      >
        <DocumentPanel
          docs={docs}
          loadError={loadError}
          refresh={refresh}
          onOpenDoc={(doc) => openViewer({ url: doc.blobUrl, filename: doc.filename, page: 1 })}
          onClose={closeDocs}
          closeRef={docsCloseRef}
        />
      </aside>

      <main inert={docsModal || viewerModal} className="min-h-0 min-w-0 flex-1">
        <Chat
          docsLoaded={docs !== null}
          readyCount={readyCount}
          processingCount={processingCount}
          sampleNames={sampleNames}
          docIds={docIds}
          onCite={(s) => openViewer({ url: s.url, filename: s.filename, page: s.page })}
          onOpenDocs={() => setDocsOpen(true)}
          onRefreshDocs={() => void refresh()}
        />
      </main>

      {viewer && (
        <>
          <div
            aria-hidden="true"
            onClick={closeViewer}
            className="fixed inset-0 z-40 hidden bg-ink/35 md:block xl:hidden"
          />
          <PdfViewer target={viewer} modal={viewerModal} onClose={closeViewer} closeRef={viewerCloseRef} />
        </>
      )}
    </div>
  )
}

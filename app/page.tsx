'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Chat from '@/components/Chat'
import { conversations, DEFAULT_TITLE, useConversations } from '@/components/conversations'
import DocumentPanel, { readError } from '@/components/DocumentPanel'
import { DocIcon, MenuIcon } from '@/components/icons'
import PdfViewer, { type ViewerTarget } from '@/components/PdfViewer'
import Sidebar, { type SidebarView } from '@/components/Sidebar'
import IconButton from '@/components/ui/IconButton'
import { StatusPill } from '@/components/ui/Pill'
import { Skeleton, SkeletonLine } from '@/components/ui/Skeleton'
import { pickStarters } from '@/lib/starters'
import type { ChatMessage, DocumentRow, Source } from '@/lib/types'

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

type LoadResult = { list: DocumentRow[]; hiddenSamples: number } | { error: string }

async function loadDocs(): Promise<LoadResult> {
  const fallback = "Couldn't load the document list."
  try {
    const res = await fetch('/api/documents', { cache: 'no-store' })
    if (!res.ok) return { error: await readError(res, fallback) }
    const body: unknown = await res.json()
    const list = Array.isArray(body) ? body : (body as { documents?: unknown } | null)?.documents
    if (!Array.isArray(list)) return { error: fallback }
    const hidden = (body as { hiddenSamples?: unknown } | null)?.hiddenSamples
    return { list: list as DocumentRow[], hiddenSamples: typeof hidden === 'number' ? hidden : 0 }
  } catch {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    return { error: offline ? "You're offline. Reconnect to load your documents." : fallback }
  }
}

// runs before first paint: tells the skeletons how many chats are coming back and whether the open one has messages
const SKELETON_HINT = `try{var s=JSON.parse(localStorage.getItem('pdf-qa:conversations:v1')),l=s.list,a=l.find(function(c){return c.id===s.activeId})||l[0],r=document.currentScript.parentElement;r.style.setProperty('--sk-chats',Math.max(1,l.length));if(a&&a.messageCount>0)r.dataset.skChat='saved'}catch(e){}`

function plural(n: number) {
  return `${n} ${n === 1 ? 'document' : 'documents'}`
}

export default function Home() {
  const [docs, setDocs] = useState<DocumentRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [hiddenSamples, setHiddenSamples] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetView, setSheetView] = useState<SidebarView>('docs')
  const [viewer, setViewer] = useState<ViewerTarget | null>(null)

  const { list: chats, activeId } = useConversations()
  const activeChat = chats.find((c) => c.id === activeId)
  // read once per conversation; Chat is keyed by the id and owns the messages after that
  const initialMessages = useMemo(() => conversations.loadMessages(activeId), [activeId])
  const saveMessages = useCallback(
    (messages: ChatMessage[]) => conversations.saveMessages(activeId, messages),
    [activeId],
  )

  // layout is CSS; these only decide which panels count as modal
  const isMd = useMediaQuery('(min-width: 768px)')
  const isXl = useMediaQuery('(min-width: 1280px)')

  const chatsButtonRef = useRef<HTMLButtonElement>(null)
  const docsButtonRef = useRef<HTMLButtonElement>(null)
  const sheetCloseRef = useRef<HTMLButtonElement>(null)
  const viewerCloseRef = useRef<HTMLButtonElement>(null)
  const viewerPaneRef = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const apply = useCallback((result: LoadResult) => {
    if ('error' in result) {
      setLoadError(result.error)
      return null
    }
    setDocs(result.list)
    setHiddenSamples(result.hiddenSamples)
    setLoadError(null)
    // its document was removed: nothing left to show
    setViewer((v) => (v && !result.list.some((d) => d.id === v.documentId) ? null : v))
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

  const sheetModal = sheetOpen && !isMd
  const viewerModal = viewer !== null && !isXl

  const openSheet = useCallback((view: SidebarView) => {
    setSheetView(view)
    setSheetOpen(true)
  }, [])

  const closeSheet = useCallback(() => {
    setSheetOpen(false)
    const opener = (sheetView === 'chats' ? chatsButtonRef : docsButtonRef).current
    // wait for inert to lift before focusing what's underneath
    requestAnimationFrame(() => opener?.focus())
  }, [sheetView])

  const closeViewer = useCallback(() => {
    setViewer(null)
    const el = returnFocus.current
    returnFocus.current = null
    // wait for inert to lift before focusing what's underneath
    requestAnimationFrame(() => {
      if (el?.isConnected) el.focus()
      // opened from the phone sheet, which has closed since: its row can't take focus
      if (el && document.activeElement !== el) docsButtonRef.current?.focus()
    })
  }, [])

  const openViewer = useCallback((target: ViewerTarget) => {
    // the latest opener wins, unless focus is sitting in the viewer itself (Safari doesn't focus clicked buttons)
    const from = document.activeElement
    if (from instanceof HTMLElement && from !== document.body && !viewerPaneRef.current?.contains(from)) {
      returnFocus.current = from
    }
    setSheetOpen(false)
    setViewer(target)
    // the viewer column narrows the chat, which can push the clicked citation out of view
    requestAnimationFrame(() => returnFocus.current?.scrollIntoView({ block: 'nearest' }))
  }, [])

  // claim is the answer sentence the marker sits in; the viewer uses it to find the sentence to highlight
  const openCitation = useCallback(
    ({ source, claim }: { source: Source; claim: string }) =>
      openViewer({
        documentId: source.documentId,
        url: source.url,
        filename: source.filename,
        page: source.page,
        cite: { chunkId: source.chunkId, n: source.n, claim },
      }),
    [openViewer],
  )

  // the open page belongs to the chat that cited it
  const leaveChat = useCallback(() => {
    returnFocus.current = null
    setViewer(null)
    setSheetOpen(false)
  }, [])

  const [nudge, setNudge] = useState(0)
  const newChat = useCallback(() => {
    leaveChat()
    // already on the blank one, so the question box answers the click
    if (conversations.create() === activeId) setNudge((n) => n + 1)
  }, [leaveChat, activeId])

  const selectChat = useCallback(
    (id: string) => {
      leaveChat()
      conversations.select(id)
    },
    [leaveChat],
  )

  const removeChat = useCallback(
    (id: string) => {
      if (id === activeId) {
        returnFocus.current = null
        setViewer(null)
      }
      conversations.remove(id)
    },
    [activeId],
  )

  useEffect(() => {
    if (sheetModal) sheetCloseRef.current?.focus()
  }, [sheetModal, sheetView])

  useEffect(() => {
    if (viewer) viewerCloseRef.current?.focus()
  }, [viewer])

  useEffect(() => {
    if (!viewer && !sheetModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (viewer) closeViewer()
      else closeSheet()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [viewer, sheetModal, closeViewer, closeSheet])

  const readyCount = docs?.filter((d) => d.status === 'ready').length ?? 0
  const processingCount = docs?.filter((d) => d.status === 'processing').length ?? 0
  const totalCount = docs?.length ?? 0
  const docIds = useMemo(() => (docs ? new Set(docs.map((d) => d.id)) : null), [docs])
  const sampleCount = docs?.filter((d) => d.sample && d.status === 'ready').length ?? 0
  const starters = useMemo(() => pickStarters(docs ?? []), [docs])

  const docsStatus =
    docs === null
      ? loadError
        ? "Documents didn't load"
        : 'Loading documents…'
      : readyCount > 0
        ? `${plural(readyCount)} ready`
        : processingCount > 0
          ? `Reading ${plural(processingCount)}…`
          : 'No documents yet'
  const title = activeChat?.title ?? DEFAULT_TITLE
  // saved chats haven't been read yet (server render, hydration)
  const hydrating = activeId === ''
  const docsLoading = docs === null && !loadError
  const underlay = sheetModal || viewerModal

  return (
    <div
      // the script below marks this div before React wakes up
      suppressHydrationWarning
      className={`app-shell mx-auto flex max-w-[1440px] flex-col overflow-hidden bg-surface md:grid md:grid-cols-[264px_minmax(0,1fr)] md:grid-rows-1 md:gap-3.5 md:bg-transparent md:py-3.5 md:pr-3.5 md:pl-1.5 lg:grid-cols-[300px_minmax(0,1fr)] ${
        viewer ? 'xl:grid-cols-[300px_minmax(0,1fr)_clamp(380px,32vw,456px)]' : ''
      }`}
    >
      <script dangerouslySetInnerHTML={{ __html: SKELETON_HINT }} />
      {/* the sidebar is 60-odd tab stops with a full chat list */}
      <a
        href="#question"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('question')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-full focus:bg-accent focus:px-4 focus:py-2.5 focus:text-ui focus:font-semibold focus:text-on-accent"
      >
        Skip to question box
      </a>
      <Sidebar
        view={sheetView}
        open={sheetOpen}
        modal={sheetModal}
        inert={viewerModal}
        onClose={closeSheet}
        closeRef={sheetCloseRef}
        chats={chats}
        activeId={activeId}
        onNewChat={newChat}
        onSelectChat={selectChat}
        onRemoveChat={removeChat}
        docsNote={docs !== null ? `${readyCount} ready` : loadError ? '' : null}
      >
        <DocumentPanel
          docs={docs}
          loadError={loadError}
          hiddenSamples={hiddenSamples}
          refresh={refresh}
          onOpenDoc={(doc) => openViewer({ documentId: doc.id, url: doc.blobUrl, filename: doc.filename, page: 1 })}
        />
      </Sidebar>

      <main
        inert={underlay}
        className="min-h-0 min-w-0 flex-1 overflow-hidden bg-surface md:rounded-pane"
      >
        {/* one column for header, thread and composer; it centres when the viewer is closed */}
        <div className="mx-auto flex h-full w-full max-w-[800px] flex-col">
          <header className="pt-safe shrink-0">
            <div className="px-safe">
              {/* min height = the status pill, so the row doesn't grow when it shows up */}
              <div className="flex items-center gap-1 px-2.5 py-1.5 md:min-h-[60px] md:gap-3.5 md:px-[30px] md:pt-[18px] md:pb-3">
                <IconButton
                  ref={chatsButtonRef}
                  label="Chats"
                  on="surface"
                  size="lg"
                  aria-haspopup="dialog"
                  aria-expanded={sheetOpen && sheetView === 'chats'}
                  onClick={() => openSheet('chats')}
                  className="md:hidden"
                >
                  <MenuIcon className="size-[21px]" />
                </IconButton>
                <div className="min-w-0 flex-1 max-md:px-1">
                  <h1 className="truncate text-read leading-tight font-bold md:text-title md:tracking-[-0.012em]">
                    {hydrating ? (
                      <>
                        <span className="sr-only">{DEFAULT_TITLE}</span>
                        <SkeletonLine width="w-[104px] [[data-sk-chat=saved]_&]:w-[min(100%,360px)]" />
                      </>
                    ) : (
                      title
                    )}
                  </h1>
                  <p className="truncate text-note leading-tight text-ink-subtle md:hidden">
                    {docsLoading ? (
                      <>
                        <span className="sr-only">{docsStatus}</span>
                        <SkeletonLine width="w-[112px]" />
                      </>
                    ) : (
                      docsStatus
                    )}
                  </p>
                </div>
                {hydrating ? (
                  <Skeleton className="hidden h-[30px] w-[154px] shrink-0 rounded-full md:[[data-sk-chat=saved]_&]:block" />
                ) : (
                  (activeChat?.messageCount ?? 0) > 0 &&
                  (docsLoading ? (
                    <Skeleton className="h-[30px] w-[154px] shrink-0 rounded-full max-md:hidden" />
                  ) : (
                    <StatusPill ok={readyCount > 0} className="max-md:hidden">
                      {docsStatus}
                    </StatusPill>
                  ))
                )}
                <button
                  ref={docsButtonRef}
                  type="button"
                  onClick={() => openSheet('docs')}
                  aria-haspopup="dialog"
                  aria-expanded={sheetOpen && sheetView === 'docs'}
                  aria-label={
                    docs === null ? 'Documents' : `Documents, ${totalCount} in the list, ${readyCount} ready`
                  }
                  title="Documents"
                  className="relative grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-150 hover:bg-canvas md:hidden"
                >
                  <DocIcon className="size-[21px]" />
                  {totalCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-[3px] right-px grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-[5px] text-[11px] font-bold text-on-accent tabular-nums"
                    >
                      {totalCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </header>

          <div className="min-h-0 flex-1">
            <Chat
              key={activeId}
              conversationId={activeId}
              initialMessages={initialMessages}
              onMessagesChange={saveMessages}
              onNewChat={newChat}
              nudge={nudge}
              docsLoaded={docs !== null}
              loadError={loadError}
              readyCount={readyCount}
              processingCount={processingCount}
              sampleCount={sampleCount}
              starters={starters}
              docIds={docIds}
              activeCite={viewer?.cite ?? null}
              onOpenCitation={openCitation}
              onOpenDocs={() => openSheet('docs')}
              onRefreshDocs={() => void refresh()}
            />
          </div>
        </div>
      </main>

      {viewer && (
        <>
          <div
            aria-hidden="true"
            onClick={closeViewer}
            className="fixed inset-0 z-40 hidden bg-scrim md:block xl:hidden"
          />
          {/* full screen on a phone, floating pane on a tablet, third column from xl */}
          <div
            ref={viewerPaneRef}
            className="fixed inset-0 z-50 min-h-0 min-w-0 overflow-hidden bg-warm md:inset-y-3.5 md:right-3.5 md:left-auto md:w-[min(456px,calc(100vw-28px))] md:rounded-pane md:shadow-float xl:static xl:z-auto xl:w-auto xl:shadow-none"
          >
            <PdfViewer target={viewer} modal={viewerModal} onClose={closeViewer} closeRef={viewerCloseRef} />
          </div>
        </>
      )}
    </div>
  )
}

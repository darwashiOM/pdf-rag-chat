'use client'

import { upload } from '@vercel/blob/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { sha256Hex } from '@/lib/hash'
import type { DocumentRow } from '@/lib/types'
import DropOverlay, { type DragPhase } from './documents/DropOverlay'
import { AlertIcon, DocIcon, TrashIcon, UploadIcon, XIcon } from './icons'
import Button from './ui/Button'
import IconButton from './ui/IconButton'
import { Pill } from './ui/Pill'
import { Skeleton, SkeletonLine, SkeletonStatus } from './ui/Skeleton'

const MAX_BYTES = 25 * 1024 * 1024

type LocalItem = {
  id: string
  name: string
  file: File | null // null when the file was rejected before upload
  // leaving = closing away because the same file is already listed
  phase: 'checking' | 'uploading' | 'processing' | 'done' | 'leaving' | 'failed'
  pct: number
  slow?: boolean // been reading a while, show the hint
  error?: string
  serverId?: string // failed row the server kept for this attempt
}

// pulls { error } out of a failed response, never the raw body
export async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await res.json()
    const msg = (body as { error?: unknown } | null)?.error
    if (typeof msg === 'string' && msg.trim()) return msg.trim().slice(0, 300)
  } catch {}
  if (res.status === 413) return 'That file is too large for the server.'
  if (res.status === 429) return 'Too many requests. Wait a moment and try again.'
  if (res.status === 408 || res.status === 504) return 'That took too long. Try again.'
  return fallback
}

function offline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

function formatMb(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function rejectReason(file: File): string | null {
  const named = file.name.toLowerCase().endsWith('.pdf')
  const typed = file.type === 'application/pdf'
  if (!typed && !(file.type === '' && named)) return 'Not a PDF. Only PDF files can be uploaded.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > MAX_BYTES) return `Too large (${formatMb(file.size)}). The limit is 25 MB.`
  return null
}

// id of the same file if it's already in the list, so a repeat is never uploaded
async function findExisting(file: File): Promise<string | null> {
  try {
    const hash = await sha256Hex(await file.arrayBuffer())
    const res = await fetch('/api/documents/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hash }),
    })
    if (!res.ok) return null
    const body = (await res.json()) as { duplicate?: { id?: string } | null } | null
    return body?.duplicate?.id ?? null
  } catch {
    // ingest checks again on the server, so just carry on
    return null
  }
}

// what a drag holds, read from the MIME types (file contents aren't readable until the drop)
function dragVerdict(dt: DataTransfer): 'over' | 'reject' {
  const files = Array.from(dt.items ?? []).filter((it) => it.kind === 'file')
  // no type to go on (Safari, odd files): let it through, the drop checks properly
  if (files.length === 0 || files.some((it) => it.type === '' || it.type === 'application/pdf')) return 'over'
  return 'reject'
}

type Props = {
  docs: DocumentRow[] | null
  loadError: string | null
  hiddenSamples: number // samples this browser removed
  refresh: () => Promise<DocumentRow[] | null>
  onOpenDoc: (doc: DocumentRow) => void
}

const ROW =
  'relative grid min-h-[58px] grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-row py-2 pr-0.5 pl-2 transition-colors duration-150 md:min-h-0 md:grid-cols-[34px_minmax(0,1fr)_auto] md:pr-1.5'
const NAME = 'text-body leading-[1.3] font-semibold md:text-ui'
const META = 'mt-px text-note leading-[1.3]'
// quiet text buttons inside a tinted row
const ROW_ACTION = 'h-11 rounded-full px-2.5 text-ui font-semibold transition-colors duration-150 disabled:opacity-45 md:h-8'

const DROP_TONE: Record<DragPhase, string> = {
  idle: 'md:border-line-dashed md:hover:border-accent md:hover:bg-accent-soft',
  over: 'md:border-accent md:bg-accent-soft',
  dropped: 'md:border-accent md:bg-accent-soft',
  reject: 'md:border-danger md:bg-danger-wash',
}

export default function DocumentPanel({ docs, loadError, hiddenSamples, refresh, onOpenDoc }: Props) {
  const [items, setItems] = useState<LocalItem[]>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [phase, setPhase] = useState<DragPhase>('idle')
  const [dropCount, setDropCount] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [announce, setAnnounce] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const docsRef = useRef<DocumentRow[]>([])
  const nextId = useRef(0)

  useEffect(() => {
    docsRef.current = docs ?? []
  }, [docs])

  const patch = useCallback((id: string, change: Partial<LocalItem>) => {
    setItems((list) => list.map((it) => (it.id === id ? { ...it, ...change } : it)))
  }, [])

  // point at the copy that's already there instead of letting the row just vanish
  const alreadyHere = useCallback(
    async (id: string, name: string, docId: string) => {
      const list = (await refresh()) ?? docsRef.current
      const sameName = list.find((d) => d.id === docId)?.filename === name
      setNotes((m) => ({
        ...m,
        [docId]: sameName ? 'Already in your list.' : `Already in your list. ${name} is the same file.`,
      }))
      patch(id, { phase: 'leaving' })
      setTimeout(() => setItems((items) => items.filter((it) => it.id !== id)), 240)
      setAnnounce(`${name} is already in your list.`)
    },
    [refresh, patch],
  )

  const run = useCallback(
    async (id: string, file: File) => {
      patch(id, { phase: 'checking', pct: 0, slow: false, error: undefined, serverId: undefined })

      const existing = await findExisting(file)
      if (existing) return alreadyHere(id, file.name, existing)

      let url: string
      try {
        const blob = await upload(file.name, file, {
          access: 'public',
          handleUploadUrl: '/api/upload',
          contentType: 'application/pdf',
          onUploadProgress: (e) => patch(id, { phase: 'uploading', pct: Math.round(e.percentage) }),
        })
        url = blob.url
      } catch {
        const error = offline()
          ? "You're offline. Reconnect and try again."
          : "The upload didn't finish. Check your connection and try again."
        patch(id, { phase: 'failed', error })
        setAnnounce(`${file.name} failed. ${error}`)
        return
      }

      patch(id, { phase: 'processing', pct: 100 })
      setTimeout(() => {
        setItems((list) => list.map((it) => (it.id === id && it.phase === 'processing' ? { ...it, slow: true } : it)))
      }, 8000)
      const before = new Set(docsRef.current.map((d) => d.id))

      let error: string
      try {
        const res = await fetch('/api/ingest', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url, filename: file.name }),
        })
        if (res.ok) {
          const body = (await res.json().catch(() => null)) as {
            documentId?: string
            skipped?: number
            duplicate?: boolean
          } | null
          if (body?.documentId && body.duplicate) return alreadyHere(id, file.name, body.documentId)
          if (body?.documentId && body.skipped && body.skipped > 0) {
            const n = body.skipped
            setNotes((m) => ({
              ...m,
              [body.documentId as string]: `${n} ${n === 1 ? 'page' : 'pages'} had no selectable text and ${n === 1 ? 'was' : 'were'} skipped.`,
            }))
          }
          await refresh()
          setAnnounce(`${file.name} is ready.`)
          const drop = () => setItems((list) => list.filter((it) => it.id !== id))
          if (!body?.documentId) return drop()
          // hold the tick over the real row for a beat, then let the real row show
          patch(id, { phase: 'done', serverId: body.documentId })
          setTimeout(drop, 1300)
          return
        }
        error = await readError(res, "This PDF couldn't be processed. Try again.")
      } catch {
        error = offline()
          ? "You're offline. Reconnect and try again."
          : "Lost contact with the server while processing. Try again."
      }

      // the server may have kept a failed row for this attempt; fold it into this one
      const after = await refresh()
      const serverRow = after?.find(
        (d) => !before.has(d.id) && d.filename === file.name && d.status === 'failed',
      )
      patch(id, { phase: 'failed', error, serverId: serverRow?.id })
      setAnnounce(`${file.name} failed. ${error}`)
    },
    [patch, refresh, alreadyHere],
  )

  // returns how many were actually started, for the drop confirm
  const addFiles = useCallback(
    (files: File[]): number => {
      if (files.length === 0) return 0
      const added: LocalItem[] = files.map((file) => {
        const reason = rejectReason(file)
        const id = `local-${nextId.current++}`
        return reason
          ? { id, name: file.name, file: null, phase: 'failed', pct: 0, error: reason }
          : { id, name: file.name, file, phase: 'checking', pct: 0 }
      })
      setItems((list) => [...added, ...list])
      // an "Already in your list." from the last add has done its job
      setNotes((m) => Object.fromEntries(Object.entries(m).filter(([, note]) => !note.startsWith('Already'))))
      // new rows go on top, so make sure that's what is showing
      listRef.current?.scrollTo({ top: 0 })
      const rejected = added.filter((it) => !it.file)
      if (rejected.length > 0) {
        setAnnounce(rejected.map((it) => `${it.name}: ${it.error}`).join(' '))
      }
      for (const it of added) {
        if (it.file) void run(it.id, it.file)
      }
      return added.length - rejected.length
    },
    [run],
  )

  // through a ref so the drag listeners aren't torn down mid-drag when addFiles changes
  const addFilesRef = useRef(addFiles)
  useEffect(() => {
    addFilesRef.current = addFiles
  }, [addFiles])

  // accept drops anywhere, so a missed drop doesn't navigate the tab to the PDF
  useEffect(() => {
    // enter/leave fire for every child the pointer crosses, so count them
    let depth = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    // the confirm runs out on its own timer; nothing else should cut it short
    const settle = () => setPhase((p) => (p === 'dropped' ? p : 'idle'))

    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth++
      clearTimeout(timer)
      setPhase(dragVerdict(e.dataTransfer!))
    }
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
      setPhase((p) => (p === 'dropped' ? p : dragVerdict(e.dataTransfer!)))
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) settle()
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      const started = addFilesRef.current(Array.from(e.dataTransfer?.files ?? []))
      if (started === 0) return setPhase('idle')
      setDropCount(started)
      setPhase('dropped')
      clearTimeout(timer)
      timer = setTimeout(() => setPhase('idle'), 900)
    }
    // a drag that ends somewhere we never hear a leave from
    const cancel = () => {
      depth = 0
      settle()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }

    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('dragend', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', key)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('dragend', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', key)
    }
  }, [])

  // best effort: clear the failed row the server kept
  const cleanupServerRow = useCallback(
    async (serverId: string | undefined) => {
      if (!serverId) return
      try {
        await fetch(`/api/documents/${encodeURIComponent(serverId)}`, { method: 'DELETE' })
      } catch {}
      void refresh()
    },
    [refresh],
  )

  function dismiss(item: LocalItem) {
    setItems((list) => list.filter((it) => it.id !== item.id))
    void cleanupServerRow(item.serverId)
    // the row is gone, so don't leave keyboard focus on nothing
    uploadRef.current?.focus()
  }

  function retry(item: LocalItem) {
    if (!item.file) return
    void cleanupServerRow(item.serverId)
    void run(item.id, item.file)
  }

  async function remove(doc: DocumentRow) {
    setDeleting(doc.id)
    setRowErrors((m) => {
      const rest = { ...m }
      delete rest[doc.id]
      return rest
    })
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(doc.id)}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(await readError(res, "Couldn't remove this document. Try again."))
      await refresh()
      setAnnounce(`${doc.filename} removed.`)
      setConfirming(null)
      // the row is gone, so don't leave keyboard focus on nothing
      uploadRef.current?.focus()
    } catch (e) {
      const fromServer = e instanceof Error && !(e instanceof TypeError)
      setRowErrors((m) => ({
        ...m,
        [doc.id]: fromServer
          ? (e as Error).message
          : offline()
            ? "You're offline. Reconnect and try again."
            : "Couldn't remove this document. Try again.",
      }))
      // the disabled button dropped focus; hand it back once it's enabled again
      requestAnimationFrame(() => {
        listRef.current?.querySelector<HTMLElement>(`[data-confirm="${CSS.escape(doc.id)}"]`)?.focus()
      })
    } finally {
      setDeleting(null)
    }
  }

  function keep(id: string) {
    setConfirming(null)
    // back to the bin it came from, once that's rendered again
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-remove="${CSS.escape(id)}"]`)?.focus()
    })
  }

  async function restoreSamples() {
    setRestoring(true)
    setRestoreError(null)
    try {
      const res = await fetch('/api/documents/restore', { method: 'POST' })
      if (!res.ok) throw new Error(await readError(res, "Couldn't restore the sample documents. Try again."))
      await refresh()
      setAnnounce('Sample documents restored.')
      // the button is gone, so don't leave keyboard focus on nothing
      uploadRef.current?.focus()
    } catch (e) {
      const fromServer = e instanceof Error && !(e instanceof TypeError)
      setRestoreError(
        fromServer
          ? (e as Error).message
          : offline()
            ? "You're offline. Reconnect and try again."
            : "Couldn't restore the sample documents. Try again.",
      )
    } finally {
      setRestoring(false)
    }
  }

  async function manualRefresh() {
    setRefreshing(true)
    await refresh()
    setRefreshing(false)
  }

  const hiddenIds = new Set(items.map((it) => it.serverId).filter(Boolean))
  const inFlightNames = new Set(items.filter((it) => it.phase === 'processing').map((it) => it.name))
  // your own uploads first, samples after
  const rows = (docs ?? [])
    .filter((d) => !hiddenIds.has(d.id) && !(d.status === 'processing' && inFlightNames.has(d.filename)))
    .sort((a, b) => Number(a.sample) - Number(b.sample))
  const anyProcessing = rows.some((d) => d.status === 'processing')
  const empty = docs !== null && rows.length === 0 && items.length === 0
  const canRestore = docs !== null && hiddenSamples > 0
  const dragging = phase !== 'idle'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* the sidebar draws the heading and the sheet's close button */}
      <DropOverlay phase={phase} count={dropCount} />

      {/* first on the phone sheet, a dashed drop zone under the list from md up */}
      <div
        className={`group/drop shrink-0 md:order-last md:mt-2.5 md:rounded-drop md:border-[1.5px] md:border-dashed md:p-3.5 md:transition-colors md:duration-200 ${DROP_TONE[phase]}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        <Button ref={uploadRef} onClick={() => inputRef.current?.click()} className="w-full active:!scale-[0.96]">
          <UploadIcon className={dragging && phase !== 'reject' ? 'md:animate-nudge' : 'md:group-hover/drop:animate-nudge'} />
          Upload PDFs
        </Button>
        <p className="mt-2 mb-2.5 text-center text-note text-ink-subtle md:mb-0">
          <span className="md:hidden">PDF files only, up to 25 MB each</span>
          <span className={`max-md:hidden ${phase === 'reject' ? 'text-danger' : dragging ? 'font-semibold text-accent-strong' : ''}`}>
            {phase === 'over' && 'Drop to upload'}
            {phase === 'reject' && 'Only PDFs can be uploaded'}
            {phase === 'dropped' && 'Got it, adding now'}
            {phase === 'idle' && 'or drop them anywhere on this page'}
          </span>
          <span className="block text-micro max-md:hidden">PDF only, up to 25 MB each</span>
        </p>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      <div
        ref={listRef}
        className="scroll-soft -mx-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5"
      >
        {loadError && (
          <div role="alert" className="mb-2 rounded-row bg-danger-wash px-3 py-2.5 text-ui text-danger">
            <p>{loadError}</p>
            <button type="button" onClick={manualRefresh} disabled={refreshing} className={`${ROW_ACTION} -ml-2.5 hover:bg-danger-soft`}>
              {refreshing ? 'Loading…' : 'Try again'}
            </button>
          </div>
        )}

        {docs === null && !loadError && (
          <>
            <SkeletonStatus>Loading documents</SkeletonStatus>
            {/* two rows, like the two samples a first visit gets */}
            {['w-[62%]', 'w-[84%]'].map((w) => (
              <div key={w} data-sk="doc-row" aria-hidden="true" className={ROW}>
                <Skeleton tone="canvas" className="size-[38px] rounded-tile md:size-[34px]" />
                <div className="min-w-0">
                  <SkeletonLine tone="canvas" className={NAME} width={w} />
                  <SkeletonLine tone="canvas" className="mt-px text-note leading-[18px]" width="w-[46%]" />
                </div>
              </div>
            ))}
          </>
        )}

        {empty && !loadError && (
          <div className="px-2 py-4">
            <p className="text-body font-semibold">No documents yet</p>
            <p className="mt-1 text-ui leading-relaxed text-ink-subtle">
              Upload one or more PDFs to ask questions about them. Scanned
              pages and images are read with OCR where possible.
              Your uploads are private to this browser.
            </p>
          </div>
        )}

        {anyProcessing && (
          <div className="mb-1 flex items-center gap-1 pl-2 text-note text-ink-muted">
            <p className="flex-1">Some documents are still being processed.</p>
            <button type="button" onClick={manualRefresh} disabled={refreshing} className={`${ROW_ACTION} shrink-0 text-accent-strong hover:bg-canvas-deep`}>
              {refreshing ? 'Checking…' : 'Check again'}
            </button>
          </div>
        )}

        <ul aria-label="Documents">
          {items.map((it) => {
            const failed = it.phase === 'failed'
            const done = it.phase === 'done'
            return (
              <li
                key={it.id}
                className={`${ROW} ${it.phase === 'leaving' ? 'animate-row-out' : 'animate-row-in'} ${
                  failed ? 'mt-1 !items-start bg-danger-wash' : ''
                }`}
              >
                <Tile tone={failed ? 'failed' : done ? 'done' : 'busy'} />
                <div className="min-w-0 self-center">
                  <p className={`${NAME} truncate`} title={it.name}>
                    {it.name}
                  </p>
                  {failed ? (
                    <p className={`${META} animate-fade-in text-danger`}>{it.error}</p>
                  ) : (
                    <p className={`${META} text-ink-subtle tabular-nums`}>{STAGE[it.phase] ?? `Uploading ${it.pct}%`}</p>
                  )}
                  {it.phase === 'processing' && it.slow && (
                    <p className={`${META} animate-row-in text-ink-subtle`}>Large or scanned files take a little longer</p>
                  )}
                </div>
                {failed && (
                  <IconButton label={`Dismiss ${it.name}`} onClick={() => dismiss(it)}>
                    <XIcon />
                  </IconButton>
                )}
                {failed && it.file && (
                  <div className="col-[2/4] -mt-2.5 animate-fade-in">
                    <button
                      type="button"
                      onClick={() => retry(it)}
                      aria-label={`Try ${it.name} again`}
                      className={`${ROW_ACTION} -ml-2.5 text-danger hover:bg-danger-soft`}
                    >
                      Try again
                    </button>
                  </div>
                )}
                {!failed && (
                  // one bar the whole way: check, real upload bytes, then a slow creep while the server reads
                  <div
                    role="progressbar"
                    aria-label={`Uploading ${it.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={it.phase === 'uploading' ? it.pct : undefined}
                    aria-valuetext={STAGE[it.phase] ?? `Uploading ${it.pct}%`}
                    className={`${BAR} ${done ? 'animate-bar-out' : ''}`}
                  >
                    <span
                      className={`relative block h-full overflow-hidden rounded-full bg-accent transition-[width] duration-300 ease-soft ${
                        it.phase === 'processing' ? 'animate-creep' : ''
                      }`}
                      style={{ width: `${fillPct(it)}%` }}
                    >
                      {(it.phase === 'checking' || it.phase === 'processing') && (
                        <span className="absolute inset-0 animate-sheen bg-linear-to-r from-transparent via-white/45 to-transparent" />
                      )}
                    </span>
                  </div>
                )}
              </li>
            )
          })}

          {rows.map((doc) => {
            const isConfirming = confirming === doc.id
            const isDeleting = deleting === doc.id
            const failed = doc.status === 'failed'
            const tinted = failed || isConfirming
            return (
              <li
                key={doc.id}
                className={`${ROW} ${tinted ? 'bg-danger-wash' : doc.status === 'ready' ? 'hover:bg-canvas-deep' : ''} ${
                  failed ? 'mt-1 !items-start' : ''
                }`}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape' || !isConfirming || isDeleting) return
                  // keep the page from also closing the sheet
                  e.stopPropagation()
                  keep(doc.id)
                }}
              >
                <Tile tone={failed ? 'failed' : doc.status === 'processing' ? 'busy' : 'ready'} />
                <div className="min-w-0 self-center">
                  {doc.status === 'ready' ? (
                    // the ::after stretches the click over the whole row
                    <button
                      type="button"
                      onClick={() => onOpenDoc(doc)}
                      title={`Open ${doc.filename}`}
                      className={`${NAME} block max-w-full text-left after:absolute after:inset-0 after:rounded-row`}
                    >
                      <span className="block truncate">{doc.filename}</span>
                    </button>
                  ) : (
                    <p className={`${NAME} truncate`} title={doc.filename}>
                      {doc.filename}
                    </p>
                  )}
                  {isConfirming ? (
                    <p className={`${META} text-danger`}>
                      {doc.sample
                        ? 'Remove this sample from your library? You can restore it any time.'
                        : 'Remove this from your list?'}
                    </p>
                  ) : (
                    <>
                      {doc.status === 'ready' && (
                        <p className={`${META} flex items-center gap-[7px] text-ink-subtle tabular-nums`}>
                          {readyMeta(doc)}
                          {doc.sample && <Pill title="A shared example that everyone sees">Sample</Pill>}
                        </p>
                      )}
                      {doc.status === 'processing' && <p className={`${META} text-ink-subtle`}>Reading pages…</p>}
                      {failed && <p className={`${META} text-danger`}>{doc.error || "This PDF couldn't be processed."}</p>}
                      {notes[doc.id] && !failed && <p className={`${META} text-ink-muted`}>{notes[doc.id]}</p>}
                    </>
                  )}
                </div>
                {!isConfirming && (
                  <IconButton label={`Remove ${doc.filename}`} data-remove={doc.id} onClick={() => setConfirming(doc.id)}>
                    <TrashIcon />
                  </IconButton>
                )}
                {doc.status === 'processing' && <BusyBar />}
                {isConfirming && (
                  <div className="relative col-[2/4] -mt-2.5 flex gap-0.5">
                    <button
                      type="button"
                      autoFocus
                      data-confirm={doc.id}
                      disabled={isDeleting}
                      onClick={() => remove(doc)}
                      className={`${ROW_ACTION} -ml-2.5 text-danger hover:bg-danger-soft`}
                    >
                      {isDeleting ? 'Removing…' : 'Remove'}
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => keep(doc.id)}
                      className={`${ROW_ACTION} text-ink-muted hover:bg-surface`}
                    >
                      Keep
                    </button>
                  </div>
                )}
                {rowErrors[doc.id] && (
                  <p role="alert" className="relative col-[2/4] text-note text-danger">
                    {rowErrors[doc.id]}
                  </p>
                )}
              </li>
            )
          })}
        </ul>

        {canRestore && (
          <div className="mt-1 pl-2">
            <button
              type="button"
              onClick={restoreSamples}
              disabled={restoring}
              className={`${ROW_ACTION} -ml-2.5 text-ink-muted hover:bg-canvas-deep hover:text-ink`}
            >
              {restoring ? 'Restoring…' : 'Restore sample documents'}
            </button>
            {restoreError && (
              <p role="alert" className="text-note text-danger">
                {restoreError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function readyMeta(doc: DocumentRow) {
  const pages = doc.pageCount ? `${doc.pageCount} ${doc.pageCount === 1 ? 'page' : 'pages'}` : ''
  if (doc.sample) return pages || 'Ready'
  return pages ? `${pages}, your upload` : 'Your upload'
}

// uploading isn't here, it carries the percent
const STAGE: Partial<Record<LocalItem['phase'], string>> = {
  checking: 'Checking…',
  processing: 'Reading pages…',
  done: 'Ready',
  leaving: 'Already in your list.',
}

// only ever moves forward: check, then upload bytes up to 70, the rest is the server reading
function fillPct(it: LocalItem) {
  if (it.phase === 'checking') return 6
  if (it.phase === 'uploading') return 10 + Math.round(it.pct * 0.6)
  if (it.phase === 'processing') return 70
  return 100
}

const BAR = 'col-[2/4] -mt-0.5 h-[5px] overflow-hidden rounded-full bg-canvas-deep'

// no real progress to show while the server reads the file
function BusyBar() {
  return (
    <div className={BAR}>
      <span className="block h-full w-[42%] animate-fill rounded-full bg-accent" />
    </div>
  )
}

const TILE = {
  ready: 'bg-accent-soft text-accent',
  busy: 'bg-surface',
  failed: 'bg-danger-soft text-danger',
  done: 'bg-accent-soft text-accent',
}

function Tile({ tone }: { tone: keyof typeof TILE }) {
  return (
    <span className={`grid size-[38px] place-items-center rounded-tile transition-colors duration-200 md:size-[34px] ${TILE[tone]}`}>
      {tone === 'ready' && <DocIcon />}
      {tone === 'failed' && <AlertIcon />}
      {tone === 'done' && (
        <svg viewBox="0 0 18 18" aria-hidden="true" className="size-[18px] animate-pop" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 9.5l3.2 3.2L14 5.8" />
        </svg>
      )}
      {tone === 'busy' && (
        <span aria-hidden="true" className="size-[18px] animate-ring rounded-full border-[2.5px] border-accent-soft border-t-accent" />
      )}
    </span>
  )
}

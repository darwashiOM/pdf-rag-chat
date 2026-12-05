'use client'

import { upload } from '@vercel/blob/client'
import { useCallback, useEffect, useRef, useState, type Ref } from 'react'
import { sha256Hex } from '@/lib/hash'
import type { DocumentRow } from '@/lib/types'

const MAX_BYTES = 25 * 1024 * 1024

type LocalItem = {
  id: string
  name: string
  file: File | null // null when the file was rejected before upload
  phase: 'uploading' | 'processing' | 'failed'
  pct: number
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

type Props = {
  docs: DocumentRow[] | null
  loadError: string | null
  refresh: () => Promise<DocumentRow[] | null>
  onOpenDoc: (doc: DocumentRow) => void
  onClose: () => void
  closeRef: Ref<HTMLButtonElement>
}

export default function DocumentPanel({ docs, loadError, refresh, onOpenDoc, onClose, closeRef }: Props) {
  const [items, setItems] = useState<LocalItem[]>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [dragging, setDragging] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [announce, setAnnounce] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<HTMLButtonElement>(null)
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
      setItems((items) => items.filter((it) => it.id !== id))
      setAnnounce(`${name} is already in your list.`)
    },
    [refresh],
  )

  const run = useCallback(
    async (id: string, file: File) => {
      patch(id, { phase: 'uploading', pct: 0, error: undefined, serverId: undefined })

      const existing = await findExisting(file)
      if (existing) return alreadyHere(id, file.name, existing)

      let url: string
      try {
        const blob = await upload(file.name, file, {
          access: 'public',
          handleUploadUrl: '/api/upload',
          contentType: 'application/pdf',
          onUploadProgress: (e) => patch(id, { pct: Math.round(e.percentage) }),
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

      patch(id, { phase: 'processing' })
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
          setItems((list) => list.filter((it) => it.id !== id))
          setAnnounce(`${file.name} is ready.`)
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

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return
      const added: LocalItem[] = files.map((file) => {
        const reason = rejectReason(file)
        const id = `local-${nextId.current++}`
        return reason
          ? { id, name: file.name, file: null, phase: 'failed', pct: 0, error: reason }
          : { id, name: file.name, file, phase: 'uploading', pct: 0 }
      })
      setItems((list) => [...added, ...list])
      const rejected = added.filter((it) => !it.file)
      if (rejected.length > 0) {
        setAnnounce(rejected.map((it) => `${it.name}: ${it.error}`).join(' '))
      }
      for (const it of added) {
        if (it.file) void run(it.id, it.file)
      }
    },
    [run],
  )

  // accept drops anywhere, so a missed drop doesn't navigate the tab to the PDF
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth++
      setDragging(true)
    }
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      addFiles(Array.from(e.dataTransfer?.files ?? []))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [addFiles])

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
    } finally {
      setDeleting(null)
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

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="pt-safe shrink-0 border-b border-line">
        <div className="px-safe">
          <div className="flex items-center gap-2 py-1.5 pl-4 pr-2 md:py-3 md:pr-4">
            <div className="min-w-0 flex-1">
              <p className="hidden text-[13px] font-medium text-ink-3 md:block">PDF Q&amp;A</p>
              <h2 className="text-[17px] font-semibold text-ink">Documents</h2>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm font-medium text-ink hover:bg-paper active:bg-well md:hidden"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5">
                <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
              Close
            </button>
          </div>
        </div>
      </header>

      <div className="px-safe shrink-0">
        <div
          className={`m-3 rounded-lg border border-dashed p-3 transition-colors ${
            dragging ? 'border-accent bg-accent-tint' : 'border-line-strong bg-paper'
          }`}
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
          <button
            ref={uploadRef}
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-[15px] font-medium text-white transition-colors hover:bg-accent-strong active:bg-accent-strong"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 11V3M4.5 6L8 2.5 11.5 6M3 13h10" />
            </svg>
            Upload PDFs
          </button>
          <p className="mt-2 text-center text-[13px] leading-snug text-ink-3">
            {dragging ? (
              'Drop to upload'
            ) : (
              <>
                <span className="hidden md:inline">Or drop files anywhere. </span>
                PDF only, up to 25 MB each.
              </>
            )}
          </p>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      <div className="pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="px-safe">
          {loadError && (
            <div role="alert" className="mx-3 mb-3 rounded-md border border-danger/30 bg-danger-tint px-3 py-2.5 text-sm text-danger">
              <p>{loadError}</p>
              <button
                type="button"
                onClick={manualRefresh}
                disabled={refreshing}
                className="mt-1 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
              >
                {refreshing ? 'Loading…' : 'Try again'}
              </button>
            </div>
          )}

          {docs === null && !loadError && (
            <p role="status" className="px-4 py-6 text-sm text-ink-3">
              Loading documents…
            </p>
          )}

          {empty && !loadError && (
            <div className="px-4 py-6">
              <p className="text-[15px] font-medium text-ink">No documents yet</p>
              <p className="mt-1 text-sm leading-relaxed text-ink-3">
                Upload one or more PDFs to ask questions about them. Scanned
                pages and images are read with OCR where possible.
                Your uploads are private to this browser.
              </p>
            </div>
          )}

          {anyProcessing && (
            <div className="mx-3 mb-2 flex items-center gap-2 rounded-md bg-paper px-3 py-1 text-[13px] text-ink-2">
              <p className="flex-1">Some documents are still being processed.</p>
              <button
                type="button"
                onClick={manualRefresh}
                disabled={refreshing}
                className="inline-flex min-h-11 items-center px-1 font-medium text-accent-strong underline underline-offset-4"
              >
                {refreshing ? 'Checking…' : 'Check again'}
              </button>
            </div>
          )}

          <ul aria-label="Documents" className="flex flex-col">
            {items.map((it) => (
              <li key={it.id} className="border-b border-line px-4 py-3">
                <div className="flex items-start gap-2.5">
                  <StatusMark status={it.phase === 'failed' ? 'failed' : 'processing'} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 break-words text-[15px] font-medium text-ink" title={it.name}>
                      {it.name}
                    </p>
                    {it.phase === 'uploading' && (
                      <>
                        <p className="mt-0.5 text-[13px] tabular-nums text-ink-3">Uploading… {it.pct}%</p>
                        <div
                          role="progressbar"
                          aria-label={`Uploading ${it.name}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={it.pct}
                          className="mt-1.5 h-1 overflow-hidden rounded-full bg-well"
                        >
                          <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${it.pct}%` }} />
                        </div>
                      </>
                    )}
                    {it.phase === 'processing' && (
                      <>
                        <p className="mt-0.5 text-[13px] text-ink-3">
                          Reading and indexing. Long files can take a minute.
                        </p>
                        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-well">
                          <div className="sweep h-full w-2/5 rounded-full bg-accent" />
                        </div>
                      </>
                    )}
                    {it.phase === 'failed' && (
                      <>
                        <p className="mt-0.5 text-[13px] leading-snug text-danger">{it.error}</p>
                        <div className="mt-1 flex gap-4">
                          {it.file && (
                            <TextButton onClick={() => retry(it)} label={`Try ${it.name} again`}>
                              Try again
                            </TextButton>
                          )}
                          <TextButton onClick={() => dismiss(it)} label={`Dismiss ${it.name}`}>
                            Dismiss
                          </TextButton>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </li>
            ))}

            {rows.map((doc) => {
              const isConfirming = confirming === doc.id
              const isDeleting = deleting === doc.id
              return (
                <li key={doc.id} className="border-b border-line">
                  <div className={`flex items-start gap-1 pl-4 ${doc.sample ? 'pr-4' : 'pr-1'}`}>
                    <div className="flex min-w-0 flex-1 items-start gap-2.5 py-3">
                      <StatusMark status={doc.status} />
                      <div className="min-w-0 flex-1">
                        {doc.status === 'ready' ? (
                          <button
                            type="button"
                            onClick={() => onOpenDoc(doc)}
                            title={`Open ${doc.filename}`}
                            className="-my-3 block w-full py-3 text-left text-[15px] font-medium text-ink underline decoration-transparent underline-offset-4 transition-colors hover:decoration-line-strong"
                          >
                            <span className="line-clamp-2 break-words">{doc.filename}</span>
                          </button>
                        ) : (
                          <p className="line-clamp-2 break-words text-[15px] font-medium text-ink" title={doc.filename}>
                            {doc.filename}
                          </p>
                        )}
                        {doc.status === 'ready' && (
                          <p className="mt-0.5 flex items-center gap-2 text-[13px] tabular-nums text-ink-3">
                            {doc.pageCount ? `${doc.pageCount} ${doc.pageCount === 1 ? 'page' : 'pages'}` : 'Ready'}
                            {doc.sample && (
                              <span
                                title="A shared example that everyone sees"
                                className="rounded-sm border border-line px-1.5 text-xs leading-[1.5] text-ink-2"
                              >
                                Sample
                              </span>
                            )}
                          </p>
                        )}
                        {doc.status === 'processing' && (
                          <p className="mt-0.5 text-[13px] text-ink-3">Processing…</p>
                        )}
                        {doc.status === 'failed' && (
                          <p className="mt-0.5 text-[13px] leading-snug text-danger">
                            {doc.error || "This PDF couldn't be processed."}
                          </p>
                        )}
                        {notes[doc.id] && doc.status !== 'failed' && (
                          <p className="mt-0.5 text-[13px] leading-snug text-ink-3">{notes[doc.id]}</p>
                        )}
                      </div>
                    </div>
                    {!doc.sample && !isConfirming && (
                      <button
                        type="button"
                        onClick={() => setConfirming(doc.id)}
                        aria-label={`Remove ${doc.filename}`}
                        className="mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-paper hover:text-danger active:bg-well"
                      >
                        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5M6.75 7v3.5M9.25 7v3.5" />
                        </svg>
                      </button>
                    )}
                  </div>
                  {isConfirming && (
                    <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
                      <p className="mr-auto text-[13px] text-ink-2">Remove this document from your list?</p>
                      <button
                        type="button"
                        autoFocus
                        disabled={isDeleting}
                        onClick={() => remove(doc)}
                        className="inline-flex min-h-11 items-center rounded-md bg-danger px-3 text-sm font-medium text-white disabled:opacity-60"
                      >
                        {isDeleting ? 'Removing…' : 'Remove'}
                      </button>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirming(null)}
                        className="inline-flex min-h-11 items-center rounded-md border border-line-strong px-3 text-sm font-medium text-ink"
                      >
                        Keep
                      </button>
                    </div>
                  )}
                  {rowErrors[doc.id] && (
                    <p role="alert" className="px-4 pb-3 text-[13px] text-danger">
                      {rowErrors[doc.id]}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}

function TextButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void
  label: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="inline-flex min-h-11 items-center text-sm font-medium text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent"
    >
      {children}
    </button>
  )
}

function StatusMark({ status }: { status: 'ready' | 'processing' | 'failed' }) {
  if (status === 'processing') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" className="spinner mt-1 size-3.5 shrink-0 text-accent" fill="none">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
        <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }
  if (status === 'failed') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-1 size-3.5 shrink-0 text-danger">
        <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-1 size-3.5 shrink-0 text-accent" fill="none">
      <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

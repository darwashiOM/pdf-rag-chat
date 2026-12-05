'use client'

import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isNotFound } from '@/lib/citations'
import type { ChatMessage, Source } from '@/lib/types'
import AnswerText from './AnswerText'

const STARTERS = [
  'What are the main recommendations?',
  'What treatment and dose are recommended, and for whom?',
  "What alternatives are given when the first choice can't be used?",
]

// shown instead of the generic ones while the matching sample is loaded
const SAMPLE_STARTERS = [
  {
    file: 'cdc-gonorrhea-treatment-2020.pdf',
    q: 'What ceftriaxone dose does CDC recommend for uncomplicated gonorrhea?',
  },
  {
    file: 'vitamin-d-covid-trial.pdf',
    q: 'What two vitamin D doses did the COVIT-TRIAL compare?',
  },
  {
    file: 'cdc-gonorrhea-treatment-2020.pdf',
    q: "What does CDC recommend when ceftriaxone can't be used?",
  },
]

const MAX_QUESTION = 2000

// bump the suffix if the stored shape ever changes
const STORE_KEY = 'pdf-qa:chat:v1'
const MAX_STORED_MESSAGES = 60
const MAX_STORED_CHARS = 1_000_000

function isSource(v: unknown): v is Source {
  const s = v as Partial<Source> | null
  return (
    !!s &&
    typeof s.n === 'number' &&
    typeof s.documentId === 'string' &&
    typeof s.filename === 'string' &&
    typeof s.page === 'number' &&
    typeof s.url === 'string' &&
    typeof s.snippet === 'string'
  )
}

// rebuild each message from scratch so nothing odd in storage reaches the UI
function loadStored(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw || raw.length > MAX_STORED_CHARS) return []
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []

    const out: ChatMessage[] = []
    for (const item of list as { id?: unknown; role?: unknown; text?: unknown; sources?: unknown }[]) {
      if (typeof item?.id !== 'string' || typeof item.text !== 'string') continue
      if (item.role !== 'user' && item.role !== 'assistant') continue
      const parts: ChatMessage['parts'] = []
      if (item.role === 'assistant' && Array.isArray(item.sources)) {
        parts.push({ type: 'data-sources', data: item.sources.filter(isSource) })
      }
      parts.push({ type: 'text', text: item.text, state: 'done' })
      out.push({ id: item.id, role: item.role, parts })
    }
    // a question that never got its answer isn't worth bringing back
    while (out.length > 0 && out[out.length - 1].role === 'user') out.pop()
    return out
  } catch {
    return []
  }
}

function saveStored(messages: ChatMessage[]) {
  try {
    const list = messages.slice(-MAX_STORED_MESSAGES).map((m) => ({
      id: m.id,
      role: m.role,
      text: textOf(m),
      sources: m.role === 'assistant' ? sourcesOf(m) : undefined,
    }))
    const raw = JSON.stringify(list)
    if (raw.length <= MAX_STORED_CHARS) localStorage.setItem(STORE_KEY, raw)
  } catch {
    // storage full or blocked: the chat still works, it just won't survive a refresh
  }
}

function clearStored() {
  try {
    localStorage.removeItem(STORE_KEY)
  } catch {}
}

function textOf(message: ChatMessage): string {
  let out = ''
  for (const part of message.parts) {
    if (part.type === 'text') out += part.text
  }
  return out
}

function sourcesOf(message: ChatMessage): Source[] {
  for (const part of message.parts) {
    if (part.type === 'data-sources' && Array.isArray(part.data)) return part.data
  }
  return []
}

// error.message is either our stream error text, a JSON { error } body, or something raw
function friendlyError(error: Error): string {
  const fallback = "Couldn't get an answer just now. Try again."
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return "You're offline. Reconnect and try again."
  }
  const raw = error.message.trim()
  try {
    const body: unknown = JSON.parse(raw)
    const msg = (body as { error?: unknown } | null)?.error
    return typeof msg === 'string' && msg.trim() ? msg.trim().slice(0, 300) : fallback
  } catch {}
  // fetch failures and html error pages aren't worth showing
  if (error instanceof TypeError || !raw || raw.length > 240 || /[<{]|fetch|network|load failed/i.test(raw)) {
    return fallback
  }
  return raw
}

type Props = {
  docsLoaded: boolean
  readyCount: number
  processingCount: number
  sampleNames: string[]
  docIds: Set<string> | null // null until the list has loaded
  onCite: (source: Source) => void
  onOpenDocs: () => void
  onRefreshDocs: () => void
}

export default function Chat({
  docsLoaded,
  readyCount,
  processingCount,
  sampleNames,
  docIds,
  onCite,
  onOpenDocs,
  onRefreshDocs,
}: Props) {
  const transport = useMemo(() => new DefaultChatTransport<ChatMessage>({ api: '/api/chat' }), [])
  const { messages, setMessages, sendMessage, status, error, regenerate, stop, clearError } =
    useChat<ChatMessage>({ transport })

  const [input, setInput] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)

  const busy = status === 'submitted' || status === 'streaming'
  const hasDocs = readyCount > 0
  const canSend = hasDocs && !busy && input.trim().length > 0

  const last = messages[messages.length - 1]
  const lastText = last?.role === 'assistant' ? textOf(last) : ''
  const waiting = busy && lastText.trim() === ''

  function onScroll() {
    const el = scrollRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    stick.current = near
    setAtBottom(near)
  }

  function toBottom() {
    const el = scrollRef.current
    if (!el) return
    stick.current = true
    setAtBottom(true)
    el.scrollTop = el.scrollHeight
  }

  // follow new tokens only while the reader is already at the bottom
  useEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [messages, status, error])

  // restore after mount, not during render, so the server and first client paint match
  useEffect(() => {
    const stored = loadStored()
    if (stored.length > 0) setMessages(stored)
  }, [setMessages])

  // an empty list is skipped so the first render can't wipe what's stored; newChat clears it
  useEffect(() => {
    if (busy || messages.length === 0) return
    saveStored(messages)
  }, [messages, busy])

  // grow the box with its content, up to a cap
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  function ask(text: string) {
    const question = text.trim()
    if (!question || busy || !hasDocs) return
    if (error) clearError()
    stick.current = true
    setAtBottom(true)
    setInput('')
    void sendMessage({ text: question })
  }

  function retry() {
    stick.current = true
    clearError()
    void regenerate()
  }

  function newChat() {
    setMessages([])
    clearError()
    clearStored()
    setConfirmClear(false)
    stick.current = true
    setAtBottom(true)
    // on a phone this would pop the keyboard over the starter questions
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus()
  }

  async function stopAnswer() {
    const unanswered = waiting
    await stop()
    if (!unanswered) return
    // nothing was written yet, so hand the question back instead of leaving it orphaned
    const at = messages.findLastIndex((m) => m.role === 'user')
    if (at < 0) return
    setInput(textOf(messages[at]))
    setMessages(messages.slice(0, at))
    inputRef.current?.focus()
  }

  const srStatus = waiting
    ? 'Searching your documents.'
    : status === 'streaming'
      ? 'Answering.'
      : error
        ? friendlyError(error)
        : last?.role === 'assistant' && status === 'ready'
          ? `Answer: ${lastText.replace(/\s*\[[\d,\s]+\]/g, '')}`
          : ''

  let hint: React.ReactNode = null
  if (docsLoaded && !hasDocs) {
    hint =
      processingCount > 0 ? (
        'Your documents are still being processed. You can ask once one is ready.'
      ) : (
        <>
          Upload a PDF before asking.{' '}
          <button
            type="button"
            onClick={onOpenDocs}
            className="font-medium text-accent-strong underline underline-offset-4 md:hidden"
          >
            Open documents
          </button>
        </>
      )
  }

  return (
    <section aria-label="Questions and answers" className="relative flex h-full min-h-0 flex-col">
      {messages.length > 0 && (
        <div className="shrink-0 border-b border-line bg-surface">
          <div className="px-safe">
            <div className="mx-auto flex min-h-11 w-full max-w-[44rem] items-center gap-x-2 px-4 md:px-8">
              {confirmClear ? (
                <>
                  <p className="mr-auto py-2 text-[13px] text-ink-2">
                    Clear this conversation?
                  </p>
                  <button
                    type="button"
                    autoFocus
                    onClick={newChat}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setConfirmClear(false)
                    }}
                    className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-danger underline underline-offset-4"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-ink-2 underline underline-offset-4"
                  >
                    Keep
                  </button>
                </>
              ) : (
                <>
                  <p className="mr-auto text-[13px] text-ink-3">Saved in this browser</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClear(true)}
                    className="-mr-2 inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-medium text-accent-strong hover:underline hover:underline-offset-4 disabled:text-ink-3 disabled:no-underline"
                  >
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                      <path d="M8 3v10M3 8h10" />
                    </svg>
                    New chat
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={onScroll}
        tabIndex={messages.length > 0 ? 0 : undefined}
        role={messages.length > 0 ? 'region' : undefined}
        aria-label={messages.length > 0 ? 'Conversation' : undefined}
        // relative so the sr-only spans inside are clipped here, not by the app shell
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="px-safe">
          <div className="mx-auto w-full max-w-[44rem] px-4 py-6 md:px-8 md:py-10">
            {messages.length === 0 ? (
              <EmptyState
                docsLoaded={docsLoaded}
                readyCount={readyCount}
                processingCount={processingCount}
                sampleNames={sampleNames}
                onOpenDocs={onOpenDocs}
                onRefreshDocs={onRefreshDocs}
                onPick={ask}
              />
            ) : (
              <ol className="flex flex-col gap-8">
                {messages.map((message, i) => {
                  if (message.role === 'user') {
                    return (
                      <li key={message.id}>
                        <h2 className="border-l-2 border-accent pl-3 text-[17px] font-semibold leading-snug text-ink whitespace-pre-wrap break-words">
                          <span className="sr-only">Question: </span>
                          {textOf(message)}
                        </h2>
                      </li>
                    )
                  }
                  if (message.role !== 'assistant') return null
                  const text = textOf(message)
                  const active = busy && i === messages.length - 1
                  if (text.trim() === '') {
                    // the pending row below covers the active one
                    if (active || (error && i === messages.length - 1)) return null
                    return (
                      <li key={message.id} className="-mt-4 text-sm text-ink-3">
                        Stopped before an answer was written.
                      </li>
                    )
                  }
                  return (
                    <li key={message.id} className="-mt-4">
                      <AnswerText
                        text={text}
                        sources={isNotFound(text) ? [] : sourcesOf(message)}
                        streaming={active}
                        isRemoved={(s) => docIds !== null && !docIds.has(s.documentId)}
                        onCite={onCite}
                      />
                    </li>
                  )
                })}

                {waiting && (
                  <li className="-mt-4 flex items-center gap-2.5 text-[15px] text-ink-3">
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="spinner size-4 text-accent" fill="none">
                      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
                      <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    Searching your documents…
                  </li>
                )}

                {error && !busy && (
                  <li className="-mt-4">
                    <div role="alert" className="rounded-md border border-danger/30 bg-danger-tint px-4 py-3">
                      <p className="text-[15px] text-danger">{friendlyError(error)}</p>
                      <div className="mt-1 flex gap-4">
                        <button
                          type="button"
                          onClick={retry}
                          className="inline-flex min-h-11 items-center text-sm font-semibold text-danger underline underline-offset-4"
                        >
                          Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => clearError()}
                          className="inline-flex min-h-11 items-center text-sm font-medium text-ink-2 underline underline-offset-4"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  </li>
                )}
              </ol>
            )}
          </div>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {srStatus}
      </p>

      <div className="pb-safe shrink-0 border-t border-line bg-surface">
        <div className="px-safe">
          <div className="relative mx-auto w-full max-w-[44rem] px-3 py-2.5 md:px-8 md:py-4">
            {!atBottom && messages.length > 0 && (
              <button
                type="button"
                onClick={toBottom}
                className="absolute -top-14 left-1/2 inline-flex min-h-11 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink shadow-[0_4px_14px_-6px_rgba(21,33,43,0.4)]"
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 3v10M4 9l4 4 4-4" />
                </svg>
                Latest
              </button>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                ask(input)
              }}
              className="flex items-end gap-2"
            >
              <label htmlFor="question" className="sr-only">
                Ask a question about your documents
              </label>
              <textarea
                id="question"
                ref={inputRef}
                rows={1}
                value={input}
                maxLength={MAX_QUESTION}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    ask(input)
                  }
                }}
                placeholder={hasDocs || !docsLoaded ? 'Ask about your documents' : 'Upload a PDF to ask a question'}
                aria-describedby={hint ? 'question-hint' : undefined}
                enterKeyHint="send"
                // 16px keeps iOS from zooming the page on focus
                className="min-h-11 min-w-0 flex-1 resize-none rounded-md border border-line-strong bg-surface px-3 py-2.5 text-base leading-6 text-ink placeholder:text-ink-3 focus:border-accent focus:outline-2 focus:outline-offset-0 focus:outline-accent"
              />
              {/* keyed so the click that stops can't land on a reused node that's now the submit button */}
              {busy ? (
                <button
                  key="stop"
                  type="button"
                  onClick={() => void stopAnswer()}
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-[15px] font-medium text-ink hover:bg-paper active:bg-well"
                >
                  <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-ink" />
                  Stop
                </button>
              ) : (
                <button
                  key="ask"
                  type="submit"
                  disabled={!canSend}
                  className="inline-flex min-h-11 shrink-0 items-center rounded-md bg-accent px-4 text-[15px] font-medium text-white transition-colors hover:bg-accent-strong active:bg-accent-strong disabled:bg-well disabled:text-ink-3"
                >
                  Ask
                </button>
              )}
            </form>

            {hint && (
              <p id="question-hint" className="mt-2 text-[13px] leading-snug text-ink-2">
                {hint}
              </p>
            )}
            {input.length >= MAX_QUESTION && (
              <p role="status" className="mt-2 text-[13px] text-ink-2">
                Questions are limited to {MAX_QUESTION.toLocaleString('en-US')} characters.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function EmptyState({
  docsLoaded,
  readyCount,
  processingCount,
  sampleNames,
  onOpenDocs,
  onRefreshDocs,
  onPick,
}: {
  docsLoaded: boolean
  readyCount: number
  processingCount: number
  sampleNames: string[]
  onOpenDocs: () => void
  onRefreshDocs: () => void
  onPick: (question: string) => void
}) {
  if (!docsLoaded) {
    return (
      <p role="status" className="text-[15px] text-ink-3">
        Loading documents…
      </p>
    )
  }

  if (readyCount === 0 && processingCount > 0) {
    return (
      <div>
        <h1 className="font-serif text-[26px] leading-tight text-ink md:text-[32px]">
          Reading your documents
        </h1>
        <p className="mt-3 max-w-[34rem] text-[15px] leading-relaxed text-ink-2">
          {processingCount === 1 ? 'One document is' : `${processingCount} documents are`} being
          read and indexed. You can ask as soon as one is ready.
        </p>
        <button
          type="button"
          onClick={onRefreshDocs}
          className="mt-4 inline-flex min-h-11 items-center rounded-md border border-line-strong bg-surface px-4 text-[15px] font-medium text-ink hover:bg-paper"
        >
          Check again
        </button>
      </div>
    )
  }

  if (readyCount === 0) {
    return (
      <div>
        <h1 className="font-serif text-[26px] leading-tight text-ink md:text-[32px]">
          Start with a PDF
        </h1>
        <p className="mt-3 max-w-[34rem] text-[15px] leading-relaxed text-ink-2">
          Upload a guideline, paper or report, then ask about it. Each answer
          points to the page it came from, and says so when the documents
          don&apos;t cover the question.
        </p>
        <p className="mt-2 max-w-[34rem] text-[15px] leading-relaxed text-ink-3">
          Your uploads are private to this browser. Nobody else sees them or
          gets answers from them.
        </p>
        <button
          type="button"
          onClick={onOpenDocs}
          className="mt-5 inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-[15px] font-medium text-white hover:bg-accent-strong md:hidden"
        >
          Upload PDFs
        </button>
      </div>
    )
  }

  const sampleCount = sampleNames.length
  const sampleStarters = SAMPLE_STARTERS.filter((s) => sampleNames.includes(s.file)).map((s) => s.q)
  const starters = sampleStarters.length > 0 ? sampleStarters : STARTERS
  const sampleNote =
    sampleCount === 0
      ? ''
      : sampleCount === 1
        ? 'One is a shared sample that everyone sees. '
        : `${sampleCount < readyCount ? sampleCount : sampleCount === 2 ? 'Both' : 'All'} are shared samples that everyone sees. `

  return (
    <div>
      <h1 className="font-serif text-[26px] leading-tight text-ink md:text-[32px]">
        Ask about your documents
      </h1>
      <p className="mt-3 max-w-[34rem] text-[15px] leading-relaxed text-ink-2">
        Answers use only the {readyCount === 1 ? 'PDF' : `${readyCount} PDFs`} in your list and
        cite the page each claim came from. Open a citation to check it
        against the original.
      </p>
      <p className="mt-2 max-w-[34rem] text-[15px] leading-relaxed text-ink-3">
        {sampleNote}
        Anything you upload is private to this browser.
      </p>
      <h2 className="mt-7 text-[13px] font-medium text-ink-3">Try a question</h2>
      <ul className="mt-2 flex flex-col border-t border-line">
        {starters.map((q) => (
          <li key={q} className="border-b border-line">
            <button
              type="button"
              onClick={() => onPick(q)}
              className="group flex min-h-12 w-full items-center justify-between gap-3 py-2.5 text-left text-[15px] text-ink transition-colors hover:text-accent-strong"
            >
              <span>{q}</span>
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-accent" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 8h10M9 4l4 4-4 4" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

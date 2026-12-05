'use client'

import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, generateId } from 'ai'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isNotFound, stripCitations } from '@/lib/citations'
import type { ChatMessage, Source } from '@/lib/types'
import AnswerText from './AnswerText'
import { ChatHydrating, EmptySkeleton, PendingSkeleton } from './chat/ChatSkeleton'
import EmptyState from './chat/EmptyState'
import { answerTextOf, isCutShort, sourcesOf, textOf, wasReplaced, withoutLooseEnd } from './chat/message'
import { useStarterAnswers } from './chat/starters'
import { AlertIcon, ClockIcon, DownIcon, SendIcon } from './icons'
import Button from './ui/Button'

// past this many questions every new one drags a lot of history along
const LONG_CHAT = 10
// a stored answer lands this long after the click, so it reads as an answer and not a glitch
const REVEAL_MS = 320

const MAX_QUESTION = 2000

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

// the conversation props are documented in ./conversations.ts
type Props = {
  conversationId: string
  initialMessages: ChatMessage[]
  onMessagesChange: (messages: ChatMessage[]) => void
  onNewChat: () => void
  // bumps when New chat is asked for and this blank chat is already it
  nudge: number
  docsLoaded: boolean
  // set when the document list couldn't be fetched
  loadError: string | null
  readyCount: number
  processingCount: number
  sampleCount: number
  starters: string[]
  docIds: Set<string> | null // null until the list has loaded
  // the citation the viewer is showing, if any
  activeCite: { chunkId: string; n: number } | null
  // claim = the answer sentence the clicked marker closes; the viewer highlights its source sentence
  onOpenCitation: (cite: { source: Source; claim: string }) => void
  onOpenDocs: () => void
  onRefreshDocs: () => void
}

export default function Chat({
  conversationId,
  initialMessages,
  onMessagesChange,
  onNewChat,
  nudge,
  docsLoaded,
  loadError,
  readyCount,
  processingCount,
  sampleCount,
  starters,
  docIds,
  activeCite,
  onOpenCitation,
  onOpenDocs,
  onRefreshDocs,
}: Props) {
  const transport = useMemo(() => new DefaultChatTransport<ChatMessage>({ api: '/api/chat' }), [])
  const { messages, setMessages, sendMessage, status, error, regenerate, stop, clearError } =
    useChat<ChatMessage>({ id: conversationId || undefined, transport, messages: initialMessages })

  const starterAnswers = useStarterAnswers()

  const [input, setInput] = useState('')
  const [atBottom, setAtBottom] = useState(true)
  // a stored starter answer on its way in
  const [revealing, setRevealing] = useState(false)
  // which answer the open citation was clicked in; the same source number recurs across answers
  const [citedIn, setCitedIn] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const streamBusy = status === 'submitted' || status === 'streaming'
  const busy = streamBusy || revealing
  const hasDocs = readyCount > 0
  const canSend = hasDocs && !busy && input.trim().length > 0

  const last = messages[messages.length - 1]
  const lastText = last?.role === 'assistant' ? answerTextOf(last) : ''
  const waiting = busy && lastText.trim() === ''
  const questionCount = messages.filter((m) => m.role === 'user').length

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

  // follow new text only while the reader is already at the bottom
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !stick.current) return
    // but never push the question just asked off the top: a long answer should start on screen
    const fresh = messages.length > initialMessages.length
    const asked = fresh ? Array.from(el.querySelectorAll<HTMLElement>('[data-question]')).at(-1) : undefined
    el.scrollTop = Math.min(el.scrollHeight, asked ? asked.offsetTop - 8 : Infinity)
    // no scroll event fires if that didn't move anything, and "Latest" should still show for what's below
    const raf = requestAnimationFrame(onScroll)
    return () => cancelAnimationFrame(raf)
    // initialMessages is fixed for the life of this chat
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, status, error, revealing])

  // the page stores it; mid-stream states aren't worth saving, nor is a question still waiting on its answer
  useEffect(() => {
    if (!busy && messages.at(-1)?.role === 'assistant') onMessagesChange(messages)
  }, [messages, busy, onMessagesChange])

  // leaving mid-answer (another chat, a new one): useChat stops the stream, this keeps what was written
  const leave = useRef(() => {})
  useEffect(() => {
    leave.current = () => {
      if (streamBusy && lastText.trim() !== '') onMessagesChange(messages)
    }
  })
  useEffect(
    () => () => {
      if (revealTimer.current) clearTimeout(revealTimer.current)
      leave.current()
    },
    [],
  )

  // grow the box with its content, up to a cap
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  // a fresh chat is for typing. not on touch, where focus would throw the keyboard up
  useEffect(() => {
    if (initialMessages.length === 0 && window.matchMedia('(pointer: fine)').matches) {
      inputRef.current?.focus({ preventScroll: true })
    }
    // once per chat: the component is keyed by conversation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // already on the blank chat: nothing to switch to, so point at the box instead
  const [pulse, setPulse] = useState(false)
  const nudged = useRef(nudge)
  useEffect(() => {
    if (nudge === nudged.current) return
    nudged.current = nudge
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus({ preventScroll: true })
    setPulse(true)
    const t = setTimeout(() => setPulse(false), 600)
    return () => clearTimeout(t)
  }, [nudge])

  function ask(text: string) {
    const question = text.trim()
    if (!question || busy || !hasDocs) return
    if (error) clearError()
    stick.current = true
    setAtBottom(true)
    setInput('')
    void sendMessage({ text: question })
  }

  // starters were answered ahead of time; show that answer without asking again
  function pick(question: string) {
    const stored = starterAnswers.get(question)
    // only as the opening question, and only while every page it cites is still in the list
    const usable =
      stored && messages.length === 0 && docIds !== null && stored.sources.every((s) => docIds.has(s.documentId))
    if (!usable || busy || !hasDocs) {
      ask(question)
      return
    }
    stick.current = true
    setAtBottom(true)
    setInput('')
    const asked: ChatMessage = { id: generateId(), role: 'user', parts: [{ type: 'text', text: question }] }
    const answered: ChatMessage = {
      id: generateId(),
      role: 'assistant',
      parts: [
        { type: 'data-sources', data: stored.sources },
        { type: 'text', text: stored.answer },
      ],
    }
    setMessages([asked])
    setRevealing(true)
    revealTimer.current = setTimeout(() => {
      revealTimer.current = null
      setMessages([asked, answered])
      setRevealing(false)
    }, REVEAL_MS)
  }

  function retry() {
    stick.current = true
    clearError()
    void regenerate()
  }

  // nothing was written, so hand the question back instead of leaving it orphaned
  function takeBack() {
    const at = messages.findLastIndex((m) => m.role === 'user')
    if (at < 0 || messages.slice(at + 1).some((m) => answerTextOf(m).trim() !== '')) return
    if (!input.trim()) setInput(textOf(messages[at]))
    setMessages(messages.slice(0, at))
    inputRef.current?.focus()
  }

  async function stopAnswer() {
    const unanswered = waiting
    await stop()
    if (unanswered) takeBack()
  }

  function dismiss() {
    clearError()
    takeBack()
  }

  const srStatus = waiting
    ? 'Searching your documents.'
    : status === 'streaming'
      ? 'Answering.'
      : error
        ? friendlyError(error)
        : last?.role === 'assistant' && status === 'ready'
          ? `${isCutShort(last) ? 'Answer, stopped early' : 'Answer'}: ${stripCitations(
              isCutShort(last) ? withoutLooseEnd(lastText) : lastText,
            ).replace(/\*\*/g, '')}`
          : ''

  let hint: React.ReactNode = null
  if (!docsLoaded && loadError) {
    hint = (
      <>
        Your documents didn&apos;t load, so questions can&apos;t be sent yet.{' '}
        <button
          type="button"
          onClick={onRefreshDocs}
          className="font-semibold text-accent-strong underline underline-offset-4"
        >
          Try again
        </button>
      </>
    )
  } else if (docsLoaded && !hasDocs) {
    hint =
      processingCount > 0 ? (
        'Your documents are still being processed. You can ask once one is ready.'
      ) : (
        <>
          Upload a PDF before asking.{' '}
          <button
            type="button"
            onClick={onOpenDocs}
            className="font-semibold text-accent-strong underline underline-offset-4 md:hidden"
          >
            Open documents
          </button>
        </>
      )
  }

  const stopButton = (
    <Button variant="outline" size="sm" onClick={() => void stopAnswer()} className="mt-2 self-start pr-3.5 pl-[11px]">
      <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-accent" />
      Stop
    </Button>
  )

  const empty = messages.length === 0

  return (
    <section aria-label="Questions and answers" className="relative flex h-full min-h-0 flex-col">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        tabIndex={empty ? undefined : 0}
        role={empty ? undefined : 'region'}
        aria-label={empty ? undefined : 'Conversation'}
        // relative so the sr-only spans inside are clipped here, not by the app shell
        className="scroll-soft relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className={`px-safe ${empty ? 'flex min-h-full flex-col justify-center' : ''}`}>
          {conversationId === '' ? (
            <ChatHydrating />
          ) : empty ? (
            <div className="mx-auto w-full max-w-[640px] px-4 pt-4 pb-6 md:px-[30px] md:pt-0 md:pb-[30px]">
              {!docsLoaded && !loadError ? (
                <EmptySkeleton />
              ) : (
                <EmptyState
                  docsLoaded={docsLoaded}
                  loadError={loadError}
                  readyCount={readyCount}
                  processingCount={processingCount}
                  sampleCount={sampleCount}
                  starters={starters}
                  onOpenDocs={onOpenDocs}
                  onRefreshDocs={onRefreshDocs}
                  onPick={pick}
                />
              )}
            </div>
          ) : (
            <ol className="flex flex-col gap-3 px-4 pt-2 pb-4 md:px-[30px] md:pt-0.5">
              {messages.map((message, i) => {
                if (message.role === 'user') {
                  return (
                    <li key={message.id} data-question className="flex justify-end">
                      <h2 className="max-w-[88%] rounded-bubble rounded-br-[6px] bg-warm px-[18px] py-[11px] text-lead leading-[1.45] font-normal break-words whitespace-pre-wrap text-pretty md:max-w-[94%]">
                        <span className="sr-only">Question: </span>
                        {textOf(message)}
                      </h2>
                    </li>
                  )
                }
                if (message.role !== 'assistant') return null
                const isLast = i === messages.length - 1
                const live = streamBusy && isLast
                // the checked answer has landed, so nothing more is coming even if the stream hasn't closed
                const replaced = wasReplaced(message)
                const active = live && !replaced
                const cutShort = !live && isCutShort(message)
                const whole = answerTextOf(message)
                const text = active || cutShort ? withoutLooseEnd(whole) : whole
                if (text.trim() === '') {
                  // the pending row below covers the active one
                  if (live || (error && isLast)) return null
                  return (
                    <li key={message.id} className="mb-1 text-ui text-ink-subtle">
                      Stopped before an answer was written.
                    </li>
                  )
                }
                return (
                  // the new key replays the fade when a refusal takes the draft's place. a pruned
                  // marker or two just settles in
                  <li
                    key={replaced && isNotFound(whole) ? `${message.id}:final` : message.id}
                    className="flex animate-veil-in flex-col max-md:mb-1"
                  >
                    <AnswerText
                      text={text}
                      sources={isNotFound(text) ? [] : sourcesOf(message)}
                      streaming={active}
                      isRemoved={(s) => docIds !== null && !docIds.has(s.documentId)}
                      isActive={(s) =>
                        activeCite !== null &&
                        citedIn === message.id &&
                        s.n === activeCite.n &&
                        s.chunkId === activeCite.chunkId
                      }
                      onCite={(source, claim) => {
                        setCitedIn(message.id)
                        onOpenCitation({ source, claim })
                      }}
                    />
                    {live && stopButton}
                    {cutShort && (
                      <p className="mt-1 text-ui text-ink-subtle">Stopped early, so this answer is incomplete.</p>
                    )}
                  </li>
                )
              })}

              {waiting && (
                <li className="mb-1 flex flex-col">
                  <PendingSkeleton />
                  {streamBusy && stopButton}
                </li>
              )}

              {error && !busy && (
                <li className="mb-1">
                  <div
                    role="alert"
                    className="flex max-w-[62ch] flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-danger-wash py-2.5 pr-2.5 pl-4"
                  >
                    <AlertIcon className="shrink-0 text-danger" />
                    <p className="min-w-0 flex-[1_1_220px] text-ui leading-[1.4] text-danger">{friendlyError(error)}</p>
                    <span className="flex gap-2 max-md:ml-[30px]">
                      <Button variant="soft" size="sm" onClick={retry}>
                        Retry
                      </Button>
                      <Button variant="outline" size="sm" onClick={dismiss}>
                        Dismiss
                      </Button>
                    </span>
                  </div>
                </li>
              )}

              {questionCount >= LONG_CHAT && (
                // plain text, not a live region: it sits here for good and shouldn't be read out again and again
                <li className="mt-1 flex flex-wrap items-center gap-3 rounded-card bg-warm px-3.5 py-3 text-ui leading-[1.4] text-ink-warm md:py-[9px] md:pr-2.5 md:pl-4">
                  <ClockIcon className="shrink-0 text-ink-warm-muted" />
                  <p className="min-w-0 flex-[1_1_220px]">
                    This conversation is getting long, which makes each question slower and more
                    expensive. Starting a new chat will be faster.
                  </p>
                  <Button variant="soft" size="sm" onClick={onNewChat} className="max-md:ml-[30px]">
                    Start a new chat
                  </Button>
                </li>
              )}
            </ol>
          )}
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {srStatus}
      </p>

      <div className="pb-safe shrink-0">
        <div className="px-safe">
          <div className="relative px-3 pt-1 pb-3 md:px-[30px]">
            {!atBottom && !empty && (
              <button
                type="button"
                onClick={toBottom}
                className="absolute -top-12 left-1/2 inline-flex h-11 -translate-x-1/2 items-center gap-1.5 rounded-full bg-surface-raised pr-4 pl-3 text-ui font-semibold shadow-float ring-[1.5px] ring-accent-line transition-colors duration-150 hover:bg-canvas md:-top-11 md:h-[34px]"
              >
                <DownIcon className="size-4 text-accent" />
                Latest
              </button>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                ask(input)
              }}
              className={`flex items-end gap-2.5 rounded-field border-[1.5px] border-transparent bg-canvas py-2 pr-2 pl-5 ring-accent-line transition-[background-color,border-color,box-shadow] duration-300 ease-soft focus-within:border-accent focus-within:bg-surface ${
                pulse ? 'ring-4' : 'ring-0'
              }`}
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
                aria-describedby="question-hint"
                enterKeyHint="send"
                // 16px keeps iOS from zooming the page on focus. the field's border is the focus ring
                className="scroll-soft min-h-12 min-w-0 flex-1 resize-none bg-transparent py-3 text-read leading-6 outline-none! placeholder:text-ink-subtle md:min-h-11 md:py-2.5"
              />
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send question"
                title="Send question"
                className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition-[background-color,translate,scale] duration-150 ease-soft enabled:hover:-translate-y-px enabled:hover:bg-accent-strong enabled:active:translate-y-0 enabled:active:scale-95 disabled:opacity-40 md:size-11"
              >
                <SendIcon />
              </button>
            </form>

            <p
              id="question-hint"
              className={`mt-1.5 ml-5 text-note leading-snug ${hint ? 'text-ink-muted' : 'text-ink-subtle max-md:hidden'}`}
            >
              {hint ?? 'Enter to send, Shift+Enter for a new line'}
            </p>
            {input.length >= MAX_QUESTION && (
              <p role="status" className="mt-1 ml-5 text-note text-ink-muted">
                Questions are limited to {MAX_QUESTION.toLocaleString('en-US')} characters.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

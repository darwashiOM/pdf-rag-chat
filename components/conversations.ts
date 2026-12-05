'use client'

/*
  Conversations, kept in this browser's localStorage. No server side.

  Reading (page level):
    const { list, activeId } = useConversations()
      list      ConversationMeta[], most recently updated first. Never empty once loaded.
      activeId  id of the open conversation. '' only during server render / hydration.

  Actions (plain functions, call from anywhere on the client):
    conversations.create()            open a blank chat (reuses the blank one if there is one), returns its id
    conversations.select(id)          switch to it; a blank chat left behind is dropped
    conversations.rename(id, title)   set the title by hand
    conversations.remove(id)          delete it and its messages; another one (or a fresh blank) becomes active
    conversations.loadMessages(id)    ChatMessage[] rebuilt and validated from storage
    conversations.saveMessages(id, messages)
                                      store them, update messageCount / updatedAt, and title the chat
                                      from its first question while it is still called "New chat"

  How <Chat> plugs in (app/page.tsx does this):
    <Chat
      key={activeId}                  // must remount per conversation; useChat only reads messages once
      conversationId={activeId}
      initialMessages={messages}      // loadMessages(activeId), read once on mount
      onMessagesChange={(m) => conversations.saveMessages(activeId, m)}
      onNewChat={conversations.create}   // for the "getting long" notice
      ...document props
    />
  Chat calls onMessagesChange whenever the list settles (not mid-stream) and does no storage
  of its own. Saving the same messages twice is a no-op, and a list with no answer in it is ignored.
*/

import { useSyncExternalStore } from 'react'
import type { ChatMessage, Source } from '@/lib/types'
import { answerTextOf, isCutShort, sourcesOf, textOf } from './chat/message'

export type ConversationMeta = {
  id: string
  title: string
  updatedAt: number
  messageCount: number
}

type State = { list: ConversationMeta[]; activeId: string }

export const DEFAULT_TITLE = 'New chat'

// bump the suffix if the stored shape ever changes
const INDEX_KEY = 'pdf-qa:conversations:v1'
const MESSAGES_KEY = 'pdf-qa:conversation:v1:'
const LEGACY_KEY = 'pdf-qa:chat:v1'

const MAX_CONVERSATIONS = 30
const MAX_STORED_MESSAGES = 60
const MAX_STORED_CHARS = 1_000_000
const MAX_TITLE = 60

const EMPTY: State = { list: [], activeId: '' }

let state: State = EMPTY
let loaded = false
const listeners = new Set<() => void>()

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

// false when storage is full or blocked; chats still work, they just won't survive a refresh
function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

function drop(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {}
}

function newId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    // randomUUID needs https; a phone on the LAN doesn't have it
    return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  }
}

function blank(): ConversationMeta {
  return { id: newId(), title: DEFAULT_TITLE, updatedAt: Date.now(), messageCount: 0 }
}

function cleanTitle(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > MAX_TITLE ? `${one.slice(0, MAX_TITLE - 1).trimEnd()}…` : one
}

function titleFrom(messages: ChatMessage[]): string {
  const first = messages.find((m) => m.role === 'user')
  return (first && cleanTitle(textOf(first))) || DEFAULT_TITLE
}

function toSource(v: unknown): Source | null {
  const s = v as Partial<Source> | null
  if (
    !s ||
    typeof s.n !== 'number' ||
    typeof s.documentId !== 'string' ||
    typeof s.filename !== 'string' ||
    typeof s.page !== 'number' ||
    typeof s.url !== 'string' ||
    typeof s.snippet !== 'string'
  ) {
    return null
  }
  return {
    // chats saved before highlighting have no chunk id
    chunkId: typeof s.chunkId === 'string' ? s.chunkId : '',
    n: s.n,
    documentId: s.documentId,
    filename: s.filename,
    page: s.page,
    url: s.url,
    snippet: s.snippet,
  }
}

// rebuild each message from scratch so nothing odd in storage reaches the UI
function parseMessages(raw: string | null): ChatMessage[] {
  try {
    if (!raw || raw.length > MAX_STORED_CHARS) return []
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []

    const out: ChatMessage[] = []
    for (const item of list as { id?: unknown; role?: unknown; text?: unknown; sources?: unknown; cutShort?: unknown }[]) {
      if (typeof item?.id !== 'string' || typeof item.text !== 'string') continue
      if (item.role !== 'user' && item.role !== 'assistant') continue
      const parts: ChatMessage['parts'] = []
      if (item.role === 'assistant' && Array.isArray(item.sources)) {
        parts.push({ type: 'data-sources', data: item.sources.map(toSource).filter((s) => s !== null) })
      }
      // 'streaming' is how a stopped answer looks, so it comes back marked as one
      parts.push({ type: 'text', text: item.text, state: item.cutShort === true ? 'streaming' : 'done' })
      out.push({ id: item.id, role: item.role, parts })
    }
    // a question that never got its answer isn't worth bringing back
    while (out.length > 0 && out[out.length - 1].role === 'user') out.pop()
    return out.slice(-MAX_STORED_MESSAGES)
  } catch {
    return []
  }
}

function serialize(messages: ChatMessage[]): string {
  let kept = messages.slice(-MAX_STORED_MESSAGES)
  for (;;) {
    const raw = JSON.stringify(
      kept.map((m) => ({
        id: m.id,
        role: m.role,
        // the checked answer, not the draft it replaced
        text: answerTextOf(m),
        // through toSource so the key order never differs from what a reload writes back
        sources: m.role === 'assistant' ? sourcesOf(m).map(toSource).filter((s) => s !== null) : undefined,
        cutShort: m.role === 'assistant' && isCutShort(m) ? true : undefined,
      })),
    )
    if (raw.length <= MAX_STORED_CHARS || kept.length <= 2) return raw
    // too big: let go of the oldest question and answer
    kept = kept.slice(2)
  }
}

function parseIndex(raw: string | null): State {
  try {
    if (!raw || raw.length > MAX_STORED_CHARS) return EMPTY
    const body = JSON.parse(raw) as { activeId?: unknown; list?: unknown } | null
    if (!body || !Array.isArray(body.list)) return EMPTY

    const seen = new Set<string>()
    const list: ConversationMeta[] = []
    for (const item of body.list as Partial<ConversationMeta>[]) {
      if (typeof item?.id !== 'string' || !/^[\w-]{1,64}$/.test(item.id) || seen.has(item.id)) continue
      if (typeof item.title !== 'string') continue
      if (!Number.isFinite(item.updatedAt) || !Number.isInteger(item.messageCount)) continue
      seen.add(item.id)
      list.push({
        id: item.id,
        title: cleanTitle(item.title) || DEFAULT_TITLE,
        updatedAt: item.updatedAt as number,
        messageCount: Math.max(0, item.messageCount as number),
      })
    }
    list.sort((a, b) => b.updatedAt - a.updatedAt)
    return {
      list: list.slice(0, MAX_CONVERSATIONS),
      activeId: typeof body.activeId === 'string' ? body.activeId : '',
    }
  } catch {
    return EMPTY
  }
}

// the single chat the app used to keep becomes the first conversation
function migrateLegacy(): ConversationMeta | null {
  const messages = parseMessages(read(LEGACY_KEY))
  if (messages.length === 0) {
    drop(LEGACY_KEY)
    return null
  }
  const meta: ConversationMeta = { ...blank(), title: titleFrom(messages), messageCount: messages.length }
  if (!write(MESSAGES_KEY + meta.id, serialize(messages))) return null
  drop(LEGACY_KEY)
  return meta
}

function boot(): State {
  let { list, activeId } = parseIndex(read(INDEX_KEY))
  if (list.length === 0) {
    const old = migrateLegacy()
    if (old) list = [old]
  }
  if (list.length === 0) list = [blank()]
  if (!list.some((c) => c.id === activeId)) activeId = list[0].id
  const next = { list, activeId }
  write(INDEX_KEY, JSON.stringify(next))
  return next
}

function current(): State {
  if (!loaded) {
    loaded = true
    state = boot()
  }
  return state
}

function set(next: State) {
  state = next
  write(INDEX_KEY, JSON.stringify(next))
  for (const notify of listeners) notify()
}

// another tab changed the list: take its list, keep our own open chat
function onStorage(e: StorageEvent) {
  if (e.key !== null && e.key !== INDEX_KEY) return
  const mine = current()
  let { list } = parseIndex(read(INDEX_KEY))
  if (list.length === 0) list = [blank()]
  state = { list, activeId: list.some((c) => c.id === mine.activeId) ? mine.activeId : list[0].id }
  for (const notify of listeners) notify()
}

function subscribe(notify: () => void) {
  if (listeners.size === 0) window.addEventListener('storage', onStorage)
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}

function select(id: string) {
  const s = current()
  if (id === s.activeId || !s.list.some((c) => c.id === id)) return
  set({ list: s.list.filter((c) => c.id === id || c.messageCount > 0), activeId: id })
}

function create(): string {
  const s = current()
  const empty = s.list.find((c) => c.messageCount === 0)
  if (empty) {
    select(empty.id)
    return empty.id
  }
  const fresh = blank()
  const list = [fresh, ...s.list]
  for (const old of list.splice(MAX_CONVERSATIONS)) drop(MESSAGES_KEY + old.id)
  set({ list, activeId: fresh.id })
  return fresh.id
}

function rename(id: string, title: string) {
  const s = current()
  const clean = cleanTitle(title)
  if (!clean) return
  set({ ...s, list: s.list.map((c) => (c.id === id ? { ...c, title: clean } : c)) })
}

function remove(id: string) {
  const s = current()
  if (!s.list.some((c) => c.id === id)) return
  drop(MESSAGES_KEY + id)
  let list = s.list.filter((c) => c.id !== id)
  if (list.length === 0) list = [blank()]
  set({ list, activeId: id === s.activeId ? list[0].id : s.activeId })
}

function loadMessages(id: string): ChatMessage[] {
  if (!id) return []
  return parseMessages(read(MESSAGES_KEY + id))
}

function saveMessages(id: string, messages: ChatMessage[]) {
  const s = current()
  const meta = s.list.find((c) => c.id === id)
  // deleted while its answer was still streaming
  if (!meta) return

  // nothing empties a chat, so [] is a stale tab or a remount
  if (messages.length === 0) return
  // a stopped or failed first question isn't a chat yet; saving it leaves a titled row that opens empty
  if (!messages.some((m) => m.role === 'assistant' && answerTextOf(m).trim() !== '')) return
  const key = MESSAGES_KEY + id
  const raw = serialize(messages)
  if (raw === read(key)) return
  if (!write(key, raw)) return

  const next: ConversationMeta = {
    id,
    title: meta.title === DEFAULT_TITLE ? titleFrom(messages) : meta.title,
    updatedAt: Date.now(),
    messageCount: messages.length,
  }
  set({ ...s, list: [next, ...s.list.filter((c) => c.id !== id)] })
}

export const conversations = { create, select, rename, remove, loadMessages, saveMessages }

export function useConversations(): State {
  return useSyncExternalStore(subscribe, current, () => EMPTY)
}

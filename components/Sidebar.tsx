'use client'

import { useRef, useState, type ReactNode, type Ref } from 'react'
import { ChatIcon, LeafIcon, PlusIcon, TrashIcon } from './icons'
import type { ConversationMeta } from './conversations'
import IconButton from './ui/IconButton'
import Sheet from './ui/Sheet'
import { Skeleton, SkeletonLine, SkeletonStatus } from './ui/Skeleton'

export type SidebarView = 'chats' | 'docs'

type Props = {
  // which half the phone sheet shows; from md up both are always visible
  view: SidebarView
  open: boolean
  modal: boolean
  inert?: boolean
  onClose: () => void
  closeRef: Ref<HTMLButtonElement>
  chats: ConversationMeta[]
  activeId: string
  onNewChat: () => void
  onSelectChat: (id: string) => void
  onRemoveChat: (id: string) => void
  // right side of the Documents heading, e.g. "3 ready". null while the list loads
  docsNote: string | null
  // the documents panel; it fills the rest of the column and scrolls itself
  children: ReactNode
}

const SIDE_H = 'mx-1 mt-[22px] mb-2 flex items-baseline justify-between text-note font-semibold text-ink-subtle max-md:hidden'

export default function Sidebar({
  view,
  open,
  modal,
  inert,
  onClose,
  closeRef,
  chats,
  activeId,
  onNewChat,
  onSelectChat,
  onRemoveChat,
  docsNote,
  children,
}: Props) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const newChatRef = useRef<HTMLButtonElement>(null)

  function remove(id: string) {
    setConfirming(null)
    onRemoveChat(id)
    // the row is gone, so don't leave keyboard focus on nothing
    newChatRef.current?.focus()
  }

  return (
    <Sheet
      open={open}
      modal={modal}
      inert={inert}
      title={view === 'chats' ? 'Chats' : 'Documents'}
      label="Chats and documents"
      onClose={onClose}
      closeRef={closeRef}
      className="min-h-0 min-w-0 md:flex md:flex-col md:pt-2.5 md:pr-1.5 md:pb-1 md:pl-3.5"
    >
      <div className="flex shrink-0 items-center gap-[11px] px-1 pt-0.5 pb-[18px] max-md:hidden">
        <div className="grid size-[38px] place-items-center rounded-[14px] rounded-bl-[5px] bg-accent text-warm">
          <LeafIcon className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="text-[17px] leading-[1.15] font-bold tracking-[-0.01em]">PDF Q&amp;A</p>
          <p className="truncate text-note text-ink-subtle">Answers with page citations</p>
        </div>
      </div>

      <div
        className={`flex min-h-0 flex-col md:shrink-0 ${view === 'chats' ? 'max-md:flex-1' : 'max-md:hidden'}`}
      >
        <button
          ref={newChatRef}
          type="button"
          // focus is headed for the question box; don't blink it out on the way
          onMouseDown={(e) => e.preventDefault()}
          onClick={onNewChat}
          className="flex h-[50px] w-full shrink-0 items-center gap-2.5 rounded-full bg-surface px-4 text-left font-semibold shadow-lip transition-[background-color,translate] duration-150 ease-soft hover:-translate-y-px hover:bg-surface-raised active:translate-y-0 max-md:text-read md:h-[46px]"
        >
          <span className="grid size-6 place-items-center rounded-full bg-accent-soft text-accent">
            <PlusIcon className="size-3.5" strokeWidth={2.2} />
          </span>
          New chat
        </button>

        <p className="mt-2 mb-2.5 text-center text-note text-ink-subtle md:hidden">Saved in this browser</p>
        <div className={SIDE_H}>
          <h2>Chats</h2>
          <span className="font-normal">Saved in this browser</span>
        </div>

        {/* saved chats not read yet. the page script sets --sk-chats so this is as tall as the list will be */}
        {activeId === '' && (
          <div className="overflow-hidden max-md:flex-1 md:h-[min(168px,calc(var(--sk-chats,1)*40px))]">
            <SkeletonStatus>Loading chats</SkeletonStatus>
            {['w-[34%]', 'w-[72%]', 'w-[58%]', 'w-[66%]', 'w-[44%]'].map((w, i) => (
              <div
                key={w}
                data-sk="chat-row"
                aria-hidden="true"
                className={`flex h-12 items-center gap-2.5 rounded-row px-3 md:h-10 ${i === 0 ? 'bg-surface' : ''}`}
              >
                <Skeleton tone={i === 0 ? 'surface' : 'canvas'} className="size-[18px] shrink-0 rounded-[6px]" />
                <SkeletonLine tone={i === 0 ? 'surface' : 'canvas'} className="flex-1" width={w} />
              </div>
            ))}
          </div>
        )}
        <ul className="scroll-soft min-h-0 overflow-y-auto overscroll-contain max-md:flex-1 md:max-h-[168px]">
          {chats.map((chat) => {
            const active = chat.id === activeId
            if (confirming === chat.id) {
              return (
                <li key={chat.id}>
                  <div
                    className="flex h-12 items-center gap-0.5 rounded-row bg-danger-wash pr-1 pl-3 text-ui md:h-10"
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return
                      // keep the page from also closing the sheet
                      e.stopPropagation()
                      setConfirming(null)
                    }}
                  >
                    <p className="mr-auto truncate text-danger">Delete this chat?</p>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => remove(chat.id)}
                      aria-label={`Delete ${chat.title}`}
                      className="h-11 rounded-full px-2.5 font-semibold text-danger hover:bg-danger-soft md:h-8"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(null)}
                      className="h-11 rounded-full px-2.5 font-semibold text-ink-muted hover:bg-surface md:h-8"
                    >
                      Keep
                    </button>
                  </div>
                </li>
              )
            }
            return (
              <li key={chat.id} className="group relative">
                <button
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  aria-current={active ? 'true' : undefined}
                  title={chat.title}
                  className={`flex h-12 w-full items-center gap-2.5 rounded-row pl-3 text-left transition-colors duration-150 md:h-10 ${
                    chat.messageCount > 0 ? 'pr-11 md:pr-3 md:group-focus-within:pr-10 md:group-hover:pr-10' : 'pr-3'
                  } ${active ? 'bg-surface font-semibold text-ink' : 'text-ink-muted hover:bg-canvas-deep'}`}
                >
                  <ChatIcon className={active ? 'text-accent' : 'text-ink-subtle'} />
                  <span className="truncate">{chat.title}</span>
                </button>
                {chat.messageCount > 0 && (
                  <IconButton
                    label={`Delete ${chat.title}`}
                    on={active ? 'surface' : 'canvas'}
                    onClick={() => setConfirming(chat.id)}
                    className="!absolute top-1/2 right-0.5 -translate-y-1/2 md:right-1 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
                  >
                    <TrashIcon className="size-4" />
                  </IconButton>
                )}
              </li>
            )
          })}
        </ul>
      </div>

      <div
        className={`flex min-h-0 flex-1 flex-col ${view === 'docs' ? '' : 'max-md:hidden'}`}
      >
        <div className={SIDE_H}>
          <h2>Documents</h2>
          {docsNote === null ? (
            <Skeleton tone="canvas" className="h-2 w-[46px] self-center rounded-full" />
          ) : (
            <span className="font-normal tabular-nums">{docsNote}</span>
          )}
        </div>
        {children}
      </div>
    </Sheet>
  )
}

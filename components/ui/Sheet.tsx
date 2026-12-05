import type { ReactNode, Ref } from 'react'
import { XIcon } from '../icons'
import IconButton from './IconButton'

type Props = {
  open: boolean
  // true while it's actually covering the page (phone + open)
  modal: boolean
  title: string
  // name for the column when it isn't a dialog
  label: string
  onClose: () => void
  closeRef?: Ref<HTMLButtonElement>
  inert?: boolean
  className?: string
  children: ReactNode
}

// bottom sheet below md; from md up it's just an <aside> in the layout
export default function Sheet({ open, modal, title, label, onClose, closeRef, inert, className = '', children }: Props) {
  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-scrim transition-opacity duration-200 md:hidden ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />
      <aside
        role={modal ? 'dialog' : undefined}
        aria-modal={modal || undefined}
        aria-label={modal ? title : label}
        inert={inert}
        className={`max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:flex max-md:max-h-[86dvh] max-md:flex-col max-md:rounded-t-pane max-md:bg-canvas max-md:px-4 max-md:pt-2.5 max-md:pb-[max(26px,env(safe-area-inset-bottom))] max-md:duration-200 max-md:ease-soft ${
          // visible straight away on open so the close button can take focus; hidden only once it has slid out
          open
            ? 'max-md:visible max-md:translate-y-0 max-md:transition-[translate]'
            : 'max-md:invisible max-md:translate-y-full max-md:transition-[translate,visibility]'
        } ${className}`}
      >
        <div aria-hidden="true" className="mx-auto mb-3 h-[5px] w-[42px] shrink-0 rounded-full bg-accent-line md:hidden" />
        <div className="flex shrink-0 items-center justify-between px-1 pb-2.5 md:hidden">
          <h2 className="text-title font-bold tracking-[-0.012em]">{title}</h2>
          <IconButton ref={closeRef} label={`Close ${title.toLowerCase()}`} size="lg" on="sheet" onClick={onClose} className="-mr-2">
            <XIcon />
          </IconButton>
        </div>
        {children}
      </aside>
    </>
  )
}

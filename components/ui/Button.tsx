import type { ButtonHTMLAttributes, Ref } from 'react'

const BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition-[background-color,border-color,translate,scale] duration-150 ease-soft disabled:pointer-events-none disabled:opacity-45'

const VARIANT = {
  // forest pill: Upload PDFs
  primary: 'bg-accent text-on-accent hover:-translate-y-px hover:bg-accent-strong active:translate-y-0 active:scale-[0.98]',
  // paper pill for tinted cards: Start a new chat
  soft: 'bg-surface text-ink hover:bg-surface-raised',
  // sage outline: Stop
  outline: 'border-[1.5px] border-accent-line text-ink-muted hover:border-accent hover:bg-canvas',
  danger: 'bg-danger text-white hover:-translate-y-px active:translate-y-0 active:scale-[0.98]',
}

// phones get the taller size so every button clears 44px
const SIZE = {
  md: 'h-[50px] px-[18px] text-read md:h-[42px] md:text-body',
  sm: 'h-11 px-3.5 text-ui md:h-[34px]',
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANT
  size?: keyof typeof SIZE
  ref?: Ref<HTMLButtonElement>
}

export default function Button({ variant = 'primary', size = 'md', className = '', type = 'button', ...rest }: Props) {
  return <button type={type} className={`${BASE} ${VARIANT[variant]} ${SIZE[size]} ${className}`} {...rest} />
}

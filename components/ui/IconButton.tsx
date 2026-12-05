import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

const BASE =
  'relative grid shrink-0 place-items-center rounded-full transition-[background-color,color,translate] duration-150 ease-soft disabled:pointer-events-none disabled:opacity-45'

// ghost hover has to contrast with whatever the button sits on
const GHOST = {
  canvas: 'text-ink-subtle hover:bg-surface hover:text-ink',
  sheet: 'text-ink hover:bg-canvas-deep',
  surface: 'text-ink hover:bg-canvas',
  warm: 'text-ink-warm-muted hover:bg-warm-deep',
}

// 44px on phones; on desktop the ::after keeps the small ones easy to hit
const SIZE = {
  sm: 'size-11 md:size-8 md:after:absolute md:after:-inset-1.5',
  md: 'size-11 md:size-[38px] md:after:absolute md:after:-inset-[3px]',
  lg: 'size-11',
}

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  label: string
  // round = the paper circles under the pdf page
  variant?: 'ghost' | 'round'
  on?: keyof typeof GHOST
  size?: keyof typeof SIZE
  ref?: Ref<HTMLButtonElement>
  children: ReactNode
}

export default function IconButton({
  label,
  variant = 'ghost',
  on = 'canvas',
  size = 'sm',
  className = '',
  type = 'button',
  ...rest
}: Props) {
  const look =
    variant === 'round'
      ? 'size-12 bg-surface text-ink hover:-translate-y-px hover:bg-surface-raised md:size-10'
      : `${SIZE[size]} ${GHOST[on]}`
  return <button type={type} aria-label={label} title={label} className={`${BASE} ${look} ${className}`} {...rest} />
}

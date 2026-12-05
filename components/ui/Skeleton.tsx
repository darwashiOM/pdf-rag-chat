import type { ReactNode } from 'react'

// pick by what the block sits on: [behind, bar, sweep]
const TONE = {
  canvas: ['canvas', 'canvas-deep', 'surface'],
  surface: ['surface', 'canvas', 'canvas-deep'],
  warm: ['warm', 'warm-deep', 'warm'],
  page: ['surface-raised', 'canvas', 'canvas-deep'],
}

export type SkeletonTone = keyof typeof TONE

// parked on the flat end when animations are off (reduced motion), so it's a plain bar then
function sweep(tone: SkeletonTone) {
  const [, bar, shine] = TONE[tone].map((c) => `var(--color-${c})`)
  return `linear-gradient(90deg, ${bar} 25%, ${shine} 37%, ${bar} 63%)`
}

type Props = { tone?: SkeletonTone; className?: string }

// a soft block. size and radius come from className
export function Skeleton({ tone = 'surface', className = 'rounded-full' }: Props) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundImage: sweep(tone) }}
      className={`block animate-shimmer bg-[length:400%_100%] ${className}`}
    />
  )
}

// one line of text: give it the real line's type classes and it takes the same height
export function SkeletonLine({ tone, className = '', width = 'w-full' }: Props & { width?: string }) {
  return (
    <span aria-hidden="true" className={`flex h-[1lh] items-center ${className}`}>
      <Skeleton tone={tone} className={`h-[0.62em] rounded-full ${width}`} />
    </span>
  )
}

// real words drawn as bars, so it wraps exactly where the loaded text will
export function SkeletonText({ tone = 'surface', children }: { tone?: SkeletonTone; children: ReactNode }) {
  const behind = `var(--color-${TONE[tone][0]})`
  return (
    <span
      aria-hidden="true"
      style={{
        // the top and bottom of each line painted over, which leaves a bar through the middle
        backgroundImage: `linear-gradient(${behind} 27%, transparent 27% 73%, ${behind} 73%), ${sweep(tone)}`,
        backgroundSize: '100% 100%, 400% 100%',
      }}
      className="animate-shimmer rounded-[0.3em] box-decoration-clone text-transparent select-none"
    >
      {children}
    </span>
  )
}

// the one thing a screen reader hears for a loading region
export function SkeletonStatus({ children = 'Loading' }: { children?: ReactNode }) {
  return (
    <span role="status" className="sr-only">
      {children}
    </span>
  )
}

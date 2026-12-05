import type { SVGProps } from 'react'

type Props = SVGProps<SVGSVGElement>

// 18px stroke icons from the Clinic mockup; size with a size-* class
function Icon({ box = 18, className = '', children, ...rest }: Props & { box?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${box} ${box}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={18}
      height={18}
      className={`flex-none ${className}`}
      {...rest}
    >
      {children}
    </svg>
  )
}

export const PlusIcon = (p: Props) => (
  <Icon box={16} {...p}>
    <path d="M8 3v10M3 8h10" />
  </Icon>
)

export const MinusIcon = (p: Props) => (
  <Icon box={16} {...p}>
    <path d="M3 8h10" />
  </Icon>
)

export const ChatIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M3 5.5A2.5 2.5 0 015.5 3h7A2.5 2.5 0 0115 5.5v4A2.5 2.5 0 0112.5 12H8.2L5 14.6V12A2.5 2.5 0 013 9.5z" />
  </Icon>
)

export const DocIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M5 2.5h5.2L13.5 5.8V14a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 14V4A1.5 1.5 0 015 2.5z" />
    <path d="M10 2.8V6h3.2M6.3 9.3h5.2M6.3 12h3.4" />
  </Icon>
)

export const TrashIcon = (p: Props) => (
  <Icon box={16} {...p}>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5M6.75 7v3.5M9.25 7v3.5" />
  </Icon>
)

export const XIcon = (p: Props) => (
  <Icon box={16} {...p}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Icon>
)

export const AlertIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M9 5.5v4.2M9 12.4v.1" />
    <circle cx="9" cy="9" r="6.5" />
  </Icon>
)

export const UploadIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M9 12V3.5M5.5 7L9 3.5 12.5 7M3.5 14.5h11" />
  </Icon>
)

export const SendIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M9 14.5v-11M4.5 8L9 3.5 13.5 8" />
  </Icon>
)

export const DownIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M9 3.5v11M4.5 10L9 14.5 13.5 10" />
  </Icon>
)

export const LeftIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M11 4L6 9l5 5" />
  </Icon>
)

export const RightIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M7 4l5 5-5 5" />
  </Icon>
)

export const OutIcon = (p: Props) => (
  <Icon box={16} {...p}>
    <path d="M6.5 3.5H3.5v9h9v-3M9 3h4v4M13 3L7.5 8.5" />
  </Icon>
)

export const NotFoundIcon = (p: Props) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="4.8" />
    <path d="M11.6 11.6L15 15M6.2 8h3.6" />
  </Icon>
)

export const ClockIcon = (p: Props) => (
  <Icon {...p}>
    <circle cx="9" cy="9" r="6.5" />
    <path d="M9 5.5V9l2.3 1.6" />
  </Icon>
)

export const MenuIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M3.5 6h11M3.5 12h7" />
  </Icon>
)

export const LeafIcon = (p: Props) => (
  <Icon box={20} {...p}>
    <path d="M4 16c0-7 4-11.5 12-12 .3 7.5-3.5 12-10 12.3" />
    <path d="M4 16c2-3.5 4.5-6 8-8" />
  </Icon>
)

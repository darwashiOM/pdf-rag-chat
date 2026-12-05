import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Page not found' }

export default function NotFound() {
  return (
    <main className="app-shell flex items-center justify-center overflow-y-auto px-5 py-10">
      <div className="w-full max-w-[440px] rounded-pane bg-surface px-7 py-10 text-center md:px-10">
        <p className="mx-auto inline-flex h-[30px] items-center rounded-full bg-accent-soft px-[13px] text-note font-bold text-accent-strong">
          404
        </p>
        <h1 className="mt-5 text-title leading-tight font-bold tracking-[-0.012em] text-balance">
          There&rsquo;s no page here
        </h1>
        <p className="mt-2.5 text-body text-pretty text-ink-muted">
          The link may be old or mistyped. Your documents and chats are where you left them.
        </p>
        {/* same look as the primary Button, but it has to be a link */}
        <Link
          href="/"
          className="mt-7 inline-flex h-[50px] items-center justify-center rounded-full bg-accent px-[18px] text-read font-semibold whitespace-nowrap text-on-accent transition-[background-color,translate,scale] duration-150 ease-soft hover:-translate-y-px hover:bg-accent-strong active:translate-y-0 active:scale-[0.98] md:h-[42px] md:text-body"
        >
          Back to your documents
        </Link>
      </div>
    </main>
  )
}

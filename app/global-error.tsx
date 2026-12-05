'use client'

import { useEffect } from 'react'
import Button from '@/components/ui/Button'
// the root layout is gone when this shows, so bring the styles along
import './globals.css'

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full">
        <title>Something went wrong</title>
        <main className="app-shell flex items-center justify-center overflow-y-auto px-5 py-10">
          <div role="alert" className="w-full max-w-[440px] rounded-pane bg-surface px-7 py-10 text-center md:px-10">
            <h1 className="text-title leading-tight font-bold tracking-[-0.012em] text-balance">The app couldn&rsquo;t load</h1>
            <p className="mt-2.5 text-body text-pretty text-ink-muted">
              It&rsquo;s on our side, not yours. Your uploaded documents are safe. Try again in a moment.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-2.5">
              <Button onClick={() => retry()}>Try again</Button>
              <Button variant="outline" onClick={() => window.location.reload()}>
                Reload the page
              </Button>
            </div>
          </div>
        </main>
      </body>
    </html>
  )
}

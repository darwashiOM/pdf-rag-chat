import { useState } from 'react'
import { RightIcon } from '../icons'
import Button from '../ui/Button'

const TITLE = 'max-w-[14ch] text-[28px] leading-[1.12] font-bold tracking-[-0.022em] text-balance md:text-display'
const LEDE = 'mt-3 max-w-[44ch] text-read text-ink-muted text-pretty'
// the three message states (error, reading, no documents) sit centred in the pane
const CENTRED = 'mx-auto flex min-h-full max-w-[46ch] flex-col items-center justify-center text-center'
const ASIDE = 'mt-2 max-w-[44ch] text-ui text-ink-subtle text-pretty'

type Props = {
  docsLoaded: boolean
  loadError: string | null
  readyCount: number
  processingCount: number
  sampleCount: number
  starters: string[]
  onOpenDocs: () => void
  onRefreshDocs: () => void
  onPick: (question: string) => void
}

export default function EmptyState({
  docsLoaded,
  loadError,
  readyCount,
  processingCount,
  sampleCount,
  starters,
  onOpenDocs,
  onRefreshDocs,
  onPick,
}: Props) {
  if (!docsLoaded && loadError) {
    return (
      <div role="alert" className={CENTRED}>
        <h2 className={TITLE}>Couldn&apos;t load your documents</h2>
        <p className={LEDE}>
          {loadError.replace(/^Couldn.t load your documents\.\s*/, '')} You can ask questions once the
          list is back.
        </p>
        <Button variant="outline" onClick={onRefreshDocs} className="mt-5">
          Try again
        </Button>
      </div>
    )
  }

  if (!docsLoaded) {
    return (
      <p role="status" className="text-body text-ink-subtle">
        Loading documents…
      </p>
    )
  }

  if (readyCount === 0 && processingCount > 0) {
    return (
      <div className={CENTRED}>
        <h2 className={TITLE}>Reading your documents</h2>
        <p className={LEDE}>
          {processingCount === 1 ? 'One document is' : `${processingCount} documents are`} being read
          and indexed. You can ask as soon as one is ready.
        </p>
        <Button variant="outline" onClick={onRefreshDocs} className="mt-5">
          Check again
        </Button>
      </div>
    )
  }

  if (readyCount === 0) {
    return (
      <div className={CENTRED}>
        <h2 className={TITLE}>Start with a PDF</h2>
        <p className={LEDE}>
          Upload a guideline, paper or report, then ask about it. Each answer points to the page it
          came from, and says so when the documents don&apos;t cover the question.
        </p>
        <p className={ASIDE}>
          Your uploads are private to this browser. Nobody else sees them or gets answers from them.
        </p>
        <Button onClick={onOpenDocs} className="mt-5 md:hidden">
          Upload PDFs
        </Button>
      </div>
    )
  }

  const sampleNote =
    sampleCount === 0
      ? ''
      : sampleCount === 1
        ? 'One is a shared sample that everyone sees. '
        : `${sampleCount < readyCount ? sampleCount : sampleCount === 2 ? 'Both' : 'All'} are shared samples that everyone sees. `

  return (
    <div>
      <h2 className={`${TITLE} md:max-w-none md:whitespace-nowrap`}>What would you like to know?</h2>
      <p className={LEDE}>
        Answers come only from the {readyCount === 1 ? 'PDF' : `${readyCount} PDFs`} in your list,
        and each one points to the page it came from.
      </p>
      <p className={ASIDE}>
        {sampleNote}
        Anything you upload is private to this browser.
      </p>
      <h3 className="mt-[30px] mb-2.5 text-note font-semibold text-ink-subtle">Try a question</h3>
      <StarterCards starters={starters} onPick={onPick} />
    </div>
  )
}

function StarterCards({ starters, onPick }: { starters: string[]; onPick: (question: string) => void }) {
  // what the page opened with shows straight away; a card that changes later (an upload finished) fades in
  const [opened] = useState(starters)
  return (
    <ul className="flex flex-col gap-2">
      {starters.map((q, i) => (
        // keyed by slot too, so a card that moves down fades with the rest instead of jumping
        <li key={`${i}:${q}`} className={opened[i] === q ? undefined : 'animate-fade-in'}>
          <button
            type="button"
            onClick={() => onPick(q)}
            className="flex min-h-[54px] w-full items-center gap-3.5 rounded-card bg-canvas py-2.5 pr-3.5 pl-[18px] text-left text-lead leading-[1.4] transition-[background-color,translate] duration-150 ease-soft hover:translate-x-[3px] hover:bg-accent-soft"
          >
            <span className="min-w-0 break-words">{q}</span>
            <RightIcon className="ml-auto shrink-0 text-accent" />
          </button>
        </li>
      ))}
    </ul>
  )
}

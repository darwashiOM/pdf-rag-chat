'use client'

import { isNotFound, splitCitations } from '@/lib/citations'
import { NOT_FOUND, type Source } from '@/lib/types'

export function truncateMiddle(name: string, max = 26): string {
  if (name.length <= max) return name
  const keep = max - 1
  const head = Math.ceil(keep * 0.6)
  return `${name.slice(0, head)}…${name.slice(name.length - (keep - head))}`
}

type Block = { type: 'text'; text: string } | { type: 'list'; items: string[] }

const BULLET = /^\s*[-*•]\s+(.*)$/
const BOLD = /\*\*([^*\n]+)\*\*/g

// the model is told to write plain text; this only tidies the bullets and bold it adds anyway
function toBlocks(text: string): Block[] {
  const blocks: Block[] = []
  let lines: string[] = []
  const flush = () => {
    const para = lines.join('\n').replace(/^\n+|\s+$/g, '')
    if (para) blocks.push({ type: 'text', text: para })
    lines = []
  }
  for (const line of text.split('\n')) {
    const bullet = BULLET.exec(line)
    if (!bullet) {
      lines.push(line)
      continue
    }
    flush()
    const prev = blocks[blocks.length - 1]
    if (prev?.type === 'list') prev.items.push(bullet[1])
    else blocks.push({ type: 'list', items: [bullet[1]] })
  }
  flush()
  return blocks
}

// bold first, citations inside it, so "**500 mg [1]**" keeps its chip
function Inline({
  text,
  sources,
  isRemoved,
  onCite,
}: {
  text: string
  sources: Source[]
  isRemoved: (source: Source) => boolean
  onCite: (source: Source) => void
}) {
  const cite = (segment: string, key: string) => {
    // two chunks from one page would show the same chip twice in a row
    let run: string[] = []
    return splitCitations(segment, sources).map((part, i) => {
      if (part.type === 'text') {
        if (part.text.trim()) run = []
        return <span key={`${key}-${i}`}>{part.text}</span>
      }
      const page = `${part.source.documentId}:${part.source.page}`
      if (run.includes(page)) return null
      run.push(page)
      return <CiteChip key={`${key}-${i}`} source={part.source} removed={isRemoved(part.source)} onCite={onCite} />
    })
  }

  const out: React.ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(BOLD)) {
    if (match.index > last) out.push(cite(text.slice(last, match.index), `t${last}`))
    out.push(
      <strong key={`b${match.index}`} className="font-semibold">
        {cite(match[1], `b${match.index}`)}
      </strong>,
    )
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(cite(text.slice(last), `t${last}`))
  return <>{out}</>
}

type Props = {
  text: string
  sources: Source[]
  streaming: boolean
  isRemoved: (source: Source) => boolean
  onCite: (source: Source) => void
}

export default function AnswerText({ text, sources, streaming, isRemoved, onCite }: Props) {
  const trimmed = text.trim()

  // don't flash half of the not-found sentence as if it were an answer
  if (streaming && trimmed && NOT_FOUND.startsWith(trimmed)) return null

  if (isNotFound(text)) {
    return (
      <div className="rounded-md border border-dashed border-line-strong bg-paper px-4 py-3">
        <p className="text-[15px] font-medium text-ink-2">{NOT_FOUND}</p>
        <p className="mt-1 text-sm text-ink-3">
          Nothing in the uploaded PDFs answers this. Try different wording, or
          check that the right document is uploaded.
        </p>
      </div>
    )
  }

  const parts = splitCitations(text, sources)
  const blocks = toBlocks(text)
  const caret = (
    <span
      aria-hidden="true"
      className="caret ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[0.18em] bg-accent"
    />
  )

  const cited: Source[] = []
  for (const part of parts) {
    if (part.type !== 'cite') continue
    const s = part.source
    if (!cited.some((c) => c.documentId === s.documentId && c.page === s.page)) {
      cited.push(s)
    }
  }

  return (
    <div>
      <div className="flex flex-col gap-2 font-serif text-[17px] leading-[1.65] text-ink break-words">
        {blocks.map((block, i) => {
          const tail = streaming && i === blocks.length - 1 && caret
          return block.type === 'list' ? (
            <ul key={i} className="flex list-disc flex-col gap-1 pl-5 marker:text-ink-3">
              {block.items.map((item, j) => (
                <li key={j}>
                  <Inline text={item} sources={sources} isRemoved={isRemoved} onCite={onCite} />
                  {j === block.items.length - 1 && tail}
                </li>
              ))}
            </ul>
          ) : (
            <p key={i} className="whitespace-pre-wrap">
              <Inline text={block.text} sources={sources} isRemoved={isRemoved} onCite={onCite} />
              {tail}
            </p>
          )
        })}
      </div>

      {cited.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="text-[13px] font-medium text-ink-3">
            {cited.length === 1 ? 'Cited page' : 'Cited pages'}
          </h3>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {cited.map((s) => {
              const removed = isRemoved(s)
              return (
                <li key={`${s.documentId}:${s.page}`}>
                  <button
                    type="button"
                    disabled={removed}
                    onClick={() => onCite(s)}
                    title={`${s.filename}, page ${s.page}`}
                    className="relative flex min-h-11 w-full items-center gap-3 rounded-md border border-line bg-surface px-3 py-2 text-left transition-colors enabled:hover:border-accent enabled:hover:bg-accent-tint enabled:active:bg-accent-tint disabled:bg-paper"
                  >
                    <span
                      className={`shrink-0 rounded-sm px-1.5 py-0.5 text-xs font-semibold tabular-nums text-white ${
                        removed ? 'bg-ink-3' : 'bg-accent'
                      }`}
                    >
                      p. {s.page}
                    </span>
                    <span className={`min-w-0 flex-1 truncate text-sm font-medium ${removed ? 'text-ink-3' : 'text-ink'}`}>
                      {truncateMiddle(s.filename, 40)}
                    </span>
                    {removed ? (
                      <span className="shrink-0 text-[13px] text-ink-3">Document removed</span>
                    ) : (
                      <span className="sr-only">Open this page</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

function CiteChip({
  source,
  removed,
  onCite,
}: {
  source: Source
  removed: boolean
  onCite: (source: Source) => void
}) {
  const where = `${source.filename}, page ${source.page}`
  return (
    <button
      type="button"
      disabled={removed}
      onClick={() => onCite(source)}
      title={removed ? `${where} (document removed)` : where}
      aria-label={removed ? `${where}, document removed` : `Open ${where}`}
      // the ::after pads the tap area a little, but stays inside the line so stacked chips don't overlap
      className="relative mx-0.5 inline-flex max-w-full items-baseline gap-1 rounded-sm border border-accent/30 bg-accent-tint px-1.5 align-baseline font-sans text-[12.5px] font-normal leading-[1.5] text-accent-strong transition-colors after:absolute after:-inset-x-1 after:-inset-y-[3px] after:content-[''] enabled:hover:border-accent enabled:hover:bg-accent enabled:hover:text-white enabled:active:bg-accent enabled:active:text-white disabled:border-line disabled:bg-paper disabled:text-ink-3 disabled:line-through"
    >
      <span className="truncate">{truncateMiddle(source.filename, 22)}</span>
      <span className="shrink-0 font-semibold tabular-nums">p. {source.page}</span>
    </button>
  )
}

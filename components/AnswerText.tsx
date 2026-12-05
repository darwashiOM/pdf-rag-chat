'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { isNotFound, splitCitations, stripCitations } from '@/lib/citations'
import { NOT_FOUND, type Source } from '@/lib/types'
import { NotFoundIcon } from './icons'
import { citeClass, Pill } from './ui/Pill'

type Block = { type: 'text'; text: string } | { type: 'list'; items: string[] }

const BULLET = /^\s*[-*•]\s+(.*)$/
const BOLD = /\*\*([^*\n]+)\*\*/g
// a full stop only ends a sentence when a new one starts after it, so "1.5 g" and "e.g. this" survive
const SENTENCE_END = /(?<=[.!?]["')\]]?)\s+(?=["'([]?[A-Z0-9])/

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

// the sentence a marker closes; the viewer looks for it on the cited page
function claimBefore(before: string): string {
  const plain = stripCitations(before).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
  const sentences = plain.split(SENTENCE_END)
  return sentences[sentences.length - 1] || plain
}

// one claim per marker in a paragraph or bullet, in reading order
function claimsIn(text: string, sources: Source[]): { source: Source; claim: string }[] {
  const out: { source: Source; claim: string }[] = []
  let before = ''
  for (const piece of splitCitations(text, sources)) {
    if (piece.type === 'text') before += piece.text
    else out.push({ source: piece.source, claim: claimBefore(before) })
  }
  return out
}

type CiteProps = {
  sources: Source[]
  isRemoved: (source: Source) => boolean
  isActive: (source: Source) => boolean
  onCite: (source: Source, claim: string) => void
}

// bold first, citations inside it, so "**500 mg [1]**" keeps its pill
function Inline({ text, sources, isRemoved, isActive, onCite }: CiteProps & { text: string }) {
  const claims = claimsIn(text, sources)
  // segments are walked in reading order, so the nth pill here is the nth claim
  let seen = 0

  const cite = (segment: string, key: string) => {
    const pieces = splitCitations(segment, sources).map((p) => ({ ...p }))
    const out: ReactNode[] = []
    let i = 0
    while (i < pieces.length) {
      const piece = pieces[i]
      if (piece.type === 'text' && pieces[i + 1]?.type !== 'cite') {
        out.push(piece.text)
        i++
        continue
      }

      // keep the last word, its pills and the full stop on one line
      let word = ''
      if (piece.type === 'text') {
        const tail = /(?:^|\s)(\S{1,24}[ \t]*)$/.exec(piece.text)
        word = tail ? tail[1] : ''
        out.push(piece.text.slice(0, piece.text.length - word.length))
        i++
      }
      const pills: ReactNode[] = []
      const shown: number[] = []
      for (;;) {
        const next = pieces[i]
        if (next?.type === 'cite') {
          const claim = claims[seen++]?.claim ?? ''
          // [1][1] is one pill
          if (!shown.includes(next.source.n)) {
            shown.push(next.source.n)
            pills.push(
              <CitePill
                key={next.source.n}
                source={next.source}
                removed={isRemoved(next.source)}
                active={isActive(next.source)}
                onClick={() => onCite(next.source, claim)}
              />,
            )
          }
          i++
        } else if (next?.type === 'text' && !next.text.trim() && pieces[i + 1]?.type === 'cite') {
          i++
        } else break
      }
      let stop = ''
      const after = pieces[i]
      if (after?.type === 'text') {
        stop = /^[.,;:!?)]+/.exec(after.text)?.[0] ?? ''
        after.text = after.text.slice(stop.length)
      }
      out.push(
        <span key={`${key}-${i}`} className="whitespace-nowrap">
          {word}
          {pills}
          {stop}
        </span>,
      )
    }
    return out
  }

  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(BOLD)) {
    if (match.index > last) out.push(...cite(text.slice(last, match.index), `t${last}`))
    out.push(
      <strong key={`b${match.index}`} className="font-semibold">
        {cite(match[1], `b${match.index}`)}
      </strong>,
    )
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(...cite(text.slice(last), `t${last}`))
  return <>{out}</>
}

type Props = CiteProps & {
  text: string
  streaming: boolean
}

export default function AnswerText({ text, sources, streaming, isRemoved, isActive, onCite }: Props) {
  const trimmed = text.trim()

  // don't flash half of the not-found sentence as if it were an answer
  if (streaming && trimmed && NOT_FOUND.startsWith(trimmed)) return null

  if (isNotFound(text)) {
    return (
      <p className="mb-1 flex max-w-[60ch] items-center gap-3 rounded-card border-[1.5px] border-dashed border-accent-line px-4 py-2.5 text-lead text-ink-muted">
        <NotFoundIcon className="text-ink-subtle" />
        {NOT_FOUND}
      </p>
    )
  }

  const blocks = toBlocks(text)
  const caret = (
    <span
      aria-hidden="true"
      className="ml-[3px] inline-block h-[18px] w-[9px] animate-caret rounded-[3px] bg-highlight align-[-3px]"
    />
  )

  // one row per cited passage, with the first sentence that leaned on it
  const cited: { source: Source; claim: string }[] = []
  for (const block of blocks) {
    for (const unit of block.type === 'list' ? block.items : [block.text]) {
      for (const c of claimsIn(unit, sources)) {
        if (!cited.some((x) => x.source.n === c.source.n)) cited.push(c)
      }
    }
  }

  const pass = { sources, isRemoved, isActive, onCite }

  return (
    <div className="mb-1 max-w-[62ch]">
      <div className="flex flex-col gap-2 text-read leading-[1.6] break-words text-pretty">
        {blocks.map((block, i) => {
          const tail = streaming && i === blocks.length - 1 && caret
          return block.type === 'list' ? (
            <ul key={i} className="flex list-disc flex-col gap-1 pl-5 marker:text-accent-line">
              {block.items.map((item, j) => (
                <li key={j}>
                  <Inline text={item} {...pass} />
                  {j === block.items.length - 1 && tail}
                </li>
              ))}
            </ul>
          ) : (
            <p key={i} className="whitespace-pre-wrap">
              <Inline text={block.text} {...pass} />
              {tail}
            </p>
          )
        })}
      </div>

      {cited.length > 0 && (
        <div className="mt-3">
          <h3 className="mb-1.5 text-note font-semibold text-ink-subtle">
            {cited.length === 1 ? 'Cited page' : 'Cited pages'}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {cited.map(({ source, claim }) => (
              <SourceCard
                key={source.n}
                source={source}
                claim={claim}
                removed={isRemoved(source)}
                active={isActive(source)}
                settled={!streaming}
                onCite={onCite}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function CitePill({
  source,
  removed,
  active,
  onClick,
}: {
  source: Source
  removed: boolean
  active: boolean
  onClick: () => void
}) {
  const where = `${source.filename}, page ${source.page}`
  return (
    <button
      type="button"
      disabled={removed}
      onClick={onClick}
      title={removed ? `${where} (document removed)` : where}
      aria-label={`Citation ${source.n}, ${where}${removed ? ', document removed' : ''}`}
      // the ::after makes it a fair tap target without growing the line
      className={`${citeClass(active && !removed)} mx-px align-[2px] after:absolute after:-inset-x-[3px] after:-inset-y-2.5 max-md:mx-1 max-md:after:-inset-x-1 enabled:hover:-translate-y-px disabled:bg-canvas disabled:text-ink-subtle disabled:line-through md:after:-inset-y-1 ${
        active ? '' : 'enabled:hover:bg-accent-line'
      }`}
    >
      {source.n}
    </button>
  )
}

// the sentence the viewer will highlight for a claim, so a card quotes the support and not the top of the chunk
const quotes = new Map<string, Promise<string>>()

function quoteFor(chunkId: string, claim: string): Promise<string> {
  const key = `${chunkId}\n${claim}`
  let quote = quotes.get(key)
  if (!quote) {
    quote = fetch('/api/highlight', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chunkId, claim: claim.slice(0, 1000) }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { sentence?: unknown } | null) => (typeof body?.sentence === 'string' ? body.sentence.trim() : ''))
      .catch(() => {
        quotes.delete(key)
        return ''
      })
    quotes.set(key, quote)
  }
  return quote
}

function SourceCard({
  source: s,
  claim,
  removed,
  active,
  settled,
  onCite,
}: {
  source: Source
  claim: string
  removed: boolean
  active: boolean
  // false while the answer is still being written and the claim keeps changing
  settled: boolean
  onCite: (source: Source, claim: string) => void
}) {
  const on = !removed && active
  // chats saved before highlighting have no chunk id; they keep the stored snippet
  const lookUp = settled && !removed && s.chunkId !== '' && claim !== ''
  const [got, setGot] = useState<{ claim: string; quote: string } | null>(null)

  useEffect(() => {
    if (!lookUp) return
    let live = true
    void quoteFor(s.chunkId, claim).then((quote) => {
      if (live) setGot({ claim, quote })
    })
    return () => {
      live = false
    }
  }, [lookUp, s.chunkId, claim])

  const ready = !lookUp || got?.claim === claim
  const quote = (lookUp && got?.claim === claim && got.quote) || s.snippet

  return (
    <li>
      <button
        type="button"
        disabled={removed}
        aria-current={on || undefined}
        onClick={() => onCite(s, claim)}
        title={`${s.filename}, page ${s.page}`}
        className={`grid w-full grid-cols-[26px_minmax(0,1fr)_auto] items-center gap-x-[11px] rounded-card border-[1.5px] pt-2 pr-3.5 pb-[9px] pl-[11px] text-left text-ui leading-[1.35] transition-colors duration-150 max-md:min-h-[60px] ${
          on ? 'border-highlight bg-highlight-wash' : 'border-transparent bg-canvas enabled:hover:bg-canvas-deep'
        }`}
      >
        <span
          className={`row-span-2 mt-px grid size-[26px] place-items-center self-start rounded-full text-micro font-bold ${
            on ? 'bg-highlight text-ink' : removed ? 'bg-surface text-ink-subtle' : 'bg-surface text-accent-strong'
          }`}
        >
          <span className="sr-only">Citation </span>
          {s.n}
        </span>
        <span className={`truncate font-semibold ${removed ? 'text-ink-subtle' : ''}`}>{s.filename}</span>
        <Pill tone="page">Page {s.page}</Pill>
        {/* one line always, so the swap from blank to quote never moves the thread */}
        <span className={`col-span-2 mt-0.5 truncate ${removed ? 'text-ink-subtle' : 'text-ink-muted'}`}>
          {removed ? 'Document removed' : ready ? `“${quote}”` : '\u00a0'}
        </span>
      </button>
    </li>
  )
}

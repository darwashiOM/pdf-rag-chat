'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { isNotFound, splitCitations, stripCitations } from '@/lib/citations'
import { NOT_FOUND, type Source } from '@/lib/types'
import { numberCitations } from './chat/numbering'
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

// a marker with the number the reader sees for it
type Cited = { source: Source; claim: string; n: number }

type CiteProps = {
  sources: Source[]
  isRemoved: (source: Source) => boolean
  isActive: (source: Source) => boolean
  onCite: (source: Source, claim: string) => void
}

// bold first, citations inside it, so "**500 mg [1]**" keeps its pill
function Inline({ text, cites, sources, isRemoved, isActive, onCite }: CiteProps & { text: string; cites: Cited[] }) {
  // segments are walked in reading order, so the nth pill here is the nth cite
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
          const cited = cites[seen++]
          // [1][1] is one pill
          if (cited && !shown.includes(cited.n)) {
            shown.push(cited.n)
            // from here on the source carries the number on the page, not the model's
            const source = { ...cited.source, n: cited.n }
            pills.push(
              <CitePill
                key={cited.n}
                source={source}
                removed={isRemoved(source)}
                active={isActive(source)}
                onClick={() => onCite(source, cited.claim)}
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
  const notFound = isNotFound(text)
  const blocks = useMemo(() => toBlocks(text), [text])

  // every marker in reading order, per paragraph or bullet
  const units = useMemo(
    () => blocks.map((b) => (b.type === 'list' ? b.items : [b.text]).map((unit) => claimsIn(unit, sources))),
    [blocks, sources],
  )
  const marks = useMemo(() => units.flat(2), [units])

  // looked up once the answer is whole, and all applied at once so the numbers settle in one step
  const wanted = useMemo(
    () => marks.filter((m) => m.source.chunkId !== '' && m.claim !== '' && !isRemoved(m.source)),
    // isRemoved is a new function every render; the marks are what change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [marks],
  )
  const picked = usePicked(wanted, !streaming && !notFound)

  const { numbers, citations } = numberCitations(
    marks.map((m) => {
      const got = picked?.get(pickKey(m.source.chunkId, m.claim))
      // a fallback is the whole passage, not a sentence: that pill keeps its own number
      return { chunkId: m.source.chunkId, claim: m.claim, sentence: got && !got.fallback ? got.sentence : undefined }
    }),
  )
  const settled = picked !== null

  // don't flash half of the not-found sentence as if it were an answer
  if (streaming && trimmed && NOT_FOUND.startsWith(trimmed)) return null

  if (notFound) {
    return (
      <p className="mb-1 flex max-w-[60ch] items-center gap-3 rounded-card border-[1.5px] border-dashed border-accent-line px-4 py-2.5 text-lead text-ink-muted">
        <NotFoundIcon className="text-ink-subtle" />
        {NOT_FOUND}
      </p>
    )
  }

  const caret = (
    <span
      aria-hidden="true"
      className="ml-[3px] inline-block h-[18px] w-[9px] animate-caret rounded-[3px] bg-highlight align-[-3px]"
    />
  )

  // the nth marker overall is the nth number
  let at = 0
  const numbered = units.map((items) => items.map((cites) => cites.map((c): Cited => ({ ...c, n: numbers[at++] }))))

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
                  <Inline text={item} cites={numbered[i][j]} {...pass} />
                  {j === block.items.length - 1 && tail}
                </li>
              ))}
            </ul>
          ) : (
            <p key={i} className="whitespace-pre-wrap">
              <Inline text={block.text} cites={numbered[i][0]} {...pass} />
              {tail}
            </p>
          )
        })}
      </div>

      {/* once the answer is whole: mid-stream the list would grow under the reader */}
      {citations.length > 0 && !streaming && (
        <div className="mt-3">
          <h3 className="mb-1.5 text-note font-semibold text-ink-subtle">
            {citations.length === 1 ? 'Cited page' : 'Cited pages'}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {/* one row per number, quoting the sentence that number highlights */}
            {citations.map((c) => {
              const source = { ...marks[c.first].source, n: c.n }
              const got = picked?.get(pickKey(c.chunkId, c.claim))
              return (
                <SourceCard
                  key={c.n}
                  source={source}
                  claim={c.claim}
                  quote={settled ? got?.sentence || source.snippet : null}
                  removed={isRemoved(source)}
                  active={isActive(source)}
                  onCite={onCite}
                />
              )
            })}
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
      aria-label={`Citation ${source.n}: ${where}${removed ? ', document removed' : ''}`}
      // the ::after makes it a fair tap target without growing the line
      // one width for 1 and 12, so a number settling never moves the line
      className={`${citeClass(active && !removed)} mx-px w-[26px] px-0! align-[2px] tabular-nums md:w-[23px] after:absolute after:-inset-x-[3px] after:-inset-y-2.5 max-md:mx-1 max-md:after:-inset-x-1 enabled:hover:-translate-y-px disabled:bg-canvas disabled:text-ink-subtle disabled:line-through md:after:-inset-y-1 ${
        active ? '' : 'enabled:hover:bg-accent-line'
      }`}
    >
      {source.n}
    </button>
  )
}

type Picked = { sentence: string; fallback: boolean }

// the sentence the viewer will highlight for a claim. settled lookups only, so an abort never poisons it
const picks = new Map<string, Picked>()
const pickKey = (chunkId: string, claim: string) => `${chunkId}\n${claim}`

// What /api/highlight picks for each claim; null until every lookup has settled (a failed one is
// just missing from the map). All or nothing, so the numbers change once and not per response.
function usePicked(marks: { source: Source; claim: string }[], enabled: boolean): Map<string, Picked> | null {
  const keys = [...new Set(marks.map((m) => pickKey(m.source.chunkId, m.claim)))]
  const sig = keys.join('\u0000')
  // sig spells out every key, so the effect reads the marks it was made from
  const missing = enabled ? keys.filter((k) => !picks.has(k)) : []
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    if (missing.length === 0) return
    const ctrl = new AbortController()
    void Promise.all(
      missing.map((key) => {
        const cut = key.indexOf('\n')
        return fetch('/api/highlight', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chunkId: key.slice(0, cut), claim: key.slice(cut + 1).slice(0, 1000) }),
          signal: ctrl.signal,
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((body: { sentence?: unknown; fallback?: unknown } | null) => {
            if (!body) return
            picks.set(key, {
              sentence: typeof body.sentence === 'string' ? body.sentence.trim() : '',
              fallback: body.fallback === true,
            })
          })
          .catch(() => {})
      }),
    ).then(() => {
      if (!ctrl.signal.aborted) setDone(sig)
    })
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, enabled])

  if (!enabled) return null
  if (missing.length > 0 && done !== sig) return null
  return picks
}

function SourceCard({
  source: s,
  claim,
  quote,
  removed,
  active,
  onCite,
}: {
  source: Source
  claim: string
  // null while the lookups are out
  quote: string | null
  removed: boolean
  active: boolean
  onCite: (source: Source, claim: string) => void
}) {
  const on = !removed && active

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
          {removed ? 'Document removed' : quote !== null ? `“${quote}”` : '\u00a0'}
        </span>
      </button>
    </li>
  )
}

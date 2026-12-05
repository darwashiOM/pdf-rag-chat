import { STARTERS } from '@/lib/starters'
import { Skeleton, SkeletonLine, SkeletonStatus, SkeletonText } from '../ui/Skeleton'

// same boxes as EmptyState's ready screen with the samples in the list, which is what a first visit lands on
export function EmptySkeleton() {
  return (
    <div>
      <SkeletonStatus>Loading your documents</SkeletonStatus>
      <div aria-hidden="true">
        <p className="max-w-[14ch] text-[28px] leading-[1.12] font-bold tracking-[-0.022em] text-balance md:max-w-none md:text-display md:whitespace-nowrap">
          <SkeletonText>What would you like to know?</SkeletonText>
        </p>
        <p className="mt-3 max-w-[44ch] text-read text-pretty">
          <SkeletonText>
            Answers come only from the 2 PDFs in your list, and each one points to the page it came from.
          </SkeletonText>
        </p>
        <p className="mt-2 max-w-[44ch] text-ui text-pretty">
          <SkeletonText>
            Both are shared samples that everyone sees. Anything you upload is private to this browser.
          </SkeletonText>
        </p>
        <p className="mt-[30px] mb-2.5 text-note font-semibold">
          <SkeletonText>Try a question</SkeletonText>
        </p>
        <ul className="flex flex-col gap-2">
          {STARTERS.map(({ question }) => (
            <li
              key={question}
              data-sk="starter"
              className="flex min-h-[54px] w-full items-center gap-3.5 rounded-card bg-canvas py-2.5 pr-3.5 pl-[18px] text-lead leading-[1.4]"
            >
              <span className="min-w-0 break-words">
                <SkeletonText tone="canvas">{question}</SkeletonText>
              </span>
              <Skeleton tone="canvas" className="ml-auto size-5 shrink-0 rounded-full" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function AnswerLines() {
  return (
    <div data-sk="answer" className="flex max-w-[62ch] flex-col text-lead leading-[1.6]">
      <SkeletonLine />
      <SkeletonLine width="w-[94%]" />
      <SkeletonLine width="w-[62%]" />
    </div>
  )
}

// a saved conversation on its way back: its question, then the start of the answer
function ThreadSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 px-4 pt-2 pb-4 md:px-[30px] md:pt-0.5">
      <div className="flex justify-end">
        <div
          data-sk="bubble"
          className="w-[72%] max-w-[400px] rounded-bubble rounded-br-[6px] bg-warm px-[18px] py-[11px] text-lead leading-[1.45]"
        >
          <SkeletonLine tone="warm" />
        </div>
      </div>
      <AnswerLines />
    </div>
  )
}

// before the browser has read its saved chats. the page script sets data-sk-chat when one is coming back
export function ChatHydrating() {
  return (
    <>
      <div className="w-full max-w-[640px] px-4 pt-4 pb-6 md:px-[30px] md:pt-0 md:pb-[30px] [[data-sk-chat=saved]_&]:hidden">
        <EmptySkeleton />
      </div>
      <div className="mb-auto hidden [[data-sk-chat=saved]_&]:block">
        <ThreadSkeleton />
      </div>
    </>
  )
}

// stands in for the answer until its first words arrive
export function PendingSkeleton() {
  return (
    <>
      <span className="sr-only">Searching your documents…</span>
      <AnswerLines />
    </>
  )
}

import { Skeleton, SkeletonStatus } from '../ui/Skeleton'

// paragraphs of a page; '' is the gap between two
const LINES = ['w-full', 'w-[96%]', 'w-full', 'w-[88%]', 'w-[40%]', '', 'w-full', 'w-[93%]', 'w-full', 'w-[97%]', 'w-[71%]', '', 'w-full', 'w-[90%]', 'w-[58%]']

// a letter-sized sheet, so the pane doesn't jump while the file or a page loads
export default function PageSkeleton({ label = 'Loading page' }: { label?: string }) {
  return (
    <div className="aspect-[8.5/11] w-full overflow-hidden rounded-page bg-surface-raised px-[11%] pt-[13%] shadow-page">
      <SkeletonStatus>{label}</SkeletonStatus>
      <Skeleton tone="page" className="h-3.5 w-[58%] rounded-full" />
      <div aria-hidden="true" className="mt-[9%] flex flex-col gap-3.5">
        {LINES.map((w, i) =>
          w ? <Skeleton key={i} tone="page" className={`h-[7px] rounded-full ${w}`} /> : <span key={i} className="h-[7px]" />,
        )}
      </div>
    </div>
  )
}

import type { JSX, ReactNode } from 'react'
import { Progress } from '@/components/ui/progress'
import { SectionLabel } from '@/components/ui/section-label'
import { cn } from '@/lib/utils'

const MOST_GLYPHS = 24

/** How far a set of files has come: the number first, then one small sheet per file while they fit in a line. */
export function ProgressCount({
  eyebrow,
  done,
  total,
  of,
  label,
  note,
  countLands = false,
}: {
  eyebrow: string
  done: number
  total: number | null
  of?: string
  label: string
  note?: ReactNode
  /** For a count that moves now and then; one that runs stays still. */
  countLands?: boolean
}): JSX.Element {
  const all = total ?? done
  const share = all > 0 ? Math.round((done / all) * 100) : 0
  return (
    <div>
      <SectionLabel as="p">{eyebrow}</SectionLabel>
      <p className="mt-2 flex items-baseline gap-2.5 tabular-nums">
        <span className="text-[52px] font-medium leading-none md:text-[64px]">
          {countLands ? done : done}
        </span>
        {of && <span className="text-muted-foreground text-xl">{of}</span>}
      </p>
      {all > 0 && all <= MOST_GLYPHS ? (
        <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={all} aria-valuenow={done} className="mt-4 flex flex-wrap gap-[5px]">
          {Array.from({ length: all }, (_, index) => (
            <span
              key={index}
              aria-hidden
              className={cn('duration-base h-5 w-[13px] rounded-[2px] rounded-tr-[5px] border transition-colors ease-out', index < done ? 'border-primary bg-primary' : 'border-muted-foreground/50')}
            />
          ))}
        </div>
      ) : (
        <Progress value={share} aria-label={label} className="bg-border mt-4 h-1.5" />
      )}
      {note && <div className="text-muted-foreground mt-3 text-[13px]">{note}</div>}
    </div>
  )
}

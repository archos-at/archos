import type { JSX } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import { box } from '../../../lib/review-overlay-geometry'

/** The dashed line on the page: where a moved piece stood in the revision before (v15). */
export function ChangeBeforeOutline({
  annotation,
  ink,
  faded = false,
}: {
  annotation: Pick<AnnotationView, 'kind' | 'change'>
  ink: string
  faded?: boolean
}): JSX.Element | null {
  const before = annotation.kind === 'change' ? annotation.change?.beforeBox : null
  if (!before) return null
  return (
    <span
      data-testid="review-change-before"
      aria-hidden
      className={cn('pointer-events-none absolute rounded-[2px] border-[1.5px] border-dashed', faded && 'opacity-25')}
      style={{ ...box(before.x, before.y, before.w, before.h), borderColor: ink }}
    />
  )
}

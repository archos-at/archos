import type { JSX } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import { box } from '../../../lib/review-overlay-geometry'

/** The dashed line on the page while its change is open: where a moved piece stood in the revision before (v15). */
export function ChangeBeforeOutline({ annotation, ink }: { annotation: Pick<AnnotationView, 'kind' | 'change'>; ink: string }): JSX.Element | null {
  const before = annotation.kind === 'change' ? annotation.change?.beforeBox : null
  if (!before) return null
  return (
    <span
      data-testid="review-change-before"
      aria-hidden
      className="pointer-events-none absolute rounded-[2px] border-[1.5px] border-dashed"
      style={{ ...box(before.x, before.y, before.w, before.h), borderColor: ink }}
    />
  )
}

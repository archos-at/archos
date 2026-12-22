import type { AnnotationView } from '@/lib/annotations/types'
import { isChange } from './review-balls'

export const CHANGE_MARK = '△'

type Referred = Pick<AnnotationView, 'number'> & Partial<Pick<AnnotationView, 'kind' | 'change'>>

/** What stands in a mark's pin: a change is stored with a number that is nobody's to read (ADR-0218). */
export const pinFace = (mark: Referred): number | string => (isChange(mark) ? CHANGE_MARK : mark.number)

/** How a sentence names a mark: a change by its „△“ and room, anything else by its number. */
export function markRef(mark: Referred): number | string {
  if (!isChange(mark)) return mark.number
  return mark.change?.area ? `${CHANGE_MARK} ${mark.change.area}` : CHANGE_MARK
}

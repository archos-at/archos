import { isMeasurement, type AnnotationView } from '@/lib/annotations/types'

export type MarkWordKey = 'annotations.measurement' | 'annotations.kinds.change' | 'annotations.issue'

/** What a mark is called on screen. An Anmerkung's kind is stored and never shown, so every issue is „Anmerkung“, as the tool that set it. */
export function markWordKey(mark: Pick<AnnotationView, 'kind'> & { shape?: AnnotationView['shape'] }): MarkWordKey {
  if (mark.shape && isMeasurement({ shape: mark.shape })) return 'annotations.measurement'
  return mark.kind === 'change' ? 'annotations.kinds.change' : 'annotations.issue'
}

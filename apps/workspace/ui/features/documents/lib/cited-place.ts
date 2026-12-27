import type { ViewerTarget } from '../stores/file-preview-store'
import type { DocumentLocus } from './document-locus'

export interface CitedPlace {
  readonly words: string
  readonly key: string
}

export function citedPlace(target: Pick<ViewerTarget, 'passage' | 'key'> | null, linked: Pick<DocumentLocus, 'highlight'>): CitedPlace | null {
  if (target?.passage) return { words: target.passage, key: target.key }
  return linked.highlight ? { words: linked.highlight, key: `link:${linked.highlight}` } : null
}

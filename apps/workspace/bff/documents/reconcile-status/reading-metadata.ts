import type { PhotoCapture } from '../photo-capture'
import type { RevisionFacts } from '../revision-facts'
import type { DocumentReference, Dossier, ReadingCoverage } from '../dossier'

export interface DocumentMetadata {
  summary?: string
  pageCount?: number
  chunkCount?: number
  contentTypes?: string[]
  tags?: string[]
  topics?: string[]
  capture?: PhotoCapture
  revisionFacts?: RevisionFacts
  dossier?: Dossier
  docReferences?: DocumentReference[]
  coverage?: ReadingCoverage
  queueAhead?: number | null
}

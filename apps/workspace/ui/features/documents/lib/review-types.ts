import type { AnnotationShape, AnnotationView } from '@/lib/annotations/types'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import type { RevisionRef } from '@/lib/documents/revision-links'
import type { ViewpointInput } from '@/lib/annotations/viewpoint-wire'
import type { Passage } from '@/lib/annotations/passage-wire'
import type { AnswerDraftSource } from '@/lib/annotations/answer-annotation-client'

export type ReviewTool = 'select' | 'point' | 'region' | 'ask' | 'measure'

export interface ReviewRevision {
  replacedBy: RevisionRef | null
  replaces: readonly RevisionRef[]
}

export interface CarriedGroup {
  from: RevisionRef
  annotations: AnnotationView[]
  load: 'ready' | 'error'
}

export interface ReviewDraft {
  page: number
  shape: AnnotationShape
  x: number
  y: number
  w: number | null
  h: number | null
  points?: PagePoint[] | null
  /** The words the Anmerkung starts with, as „Als Anmerkung“ writes a measured value. */
  body?: string
  /** A mark on a model: the view it is set on; the point is where its pin sits on the view's snapshot. */
  viewpoint?: ViewpointInput
  /** A mark on a text file: the words it quotes; it is a point on page 1 like a mark on a view. */
  passage?: Passage
  answer?: AnswerDraftSource
}

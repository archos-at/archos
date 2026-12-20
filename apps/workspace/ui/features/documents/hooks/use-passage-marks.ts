'use client'

import { useCallback, useMemo } from 'react'
import type { Passage } from '@/lib/annotations/passage-wire'
import type { AnnotationView } from '@/lib/annotations/types'
import { useDocumentReview } from './use-document-review'

type ReviewOptions = Omit<Parameters<typeof useDocumentReview>[1], 'askOnCanvas' | 'changeItems'>

export type PassageMark = AnnotationView & { passage: Passage }

const onPassage = (mark: AnnotationView): mark is PassageMark => mark.anchor === 'passage' && Boolean(mark.passage)

/** The Anmerkungen of a text file: each on the words it quotes, set from a selection of them. */
export function usePassageMarks(documentId: string, options: ReviewOptions) {
  const review = useDocumentReview(documentId, { ...options, askOnCanvas: false, changeItems: false })
  const marks = useMemo(() => review.annotations.filter(onPassage), [review.annotations])
  const { setDraft } = review
  const mark = useCallback(
    (passage: Passage) => setDraft({ page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null, passage }),
    [setDraft]
  )
  const canMark = options.enabled && review.load === 'ready' && review.canAnnotate && review.revisions.isCurrent
  return { review, marks, mark: canMark ? mark : null }
}

export type PassageMarks = ReturnType<typeof usePassageMarks>

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { isGhostMark, type AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import type { ReviewCalibration } from '../../hooks/use-review-calibration'
import { readDocumentLocus } from '../../lib/document-locus'
import { readReviewParams } from '../../lib/open-review'
import { tapeInHand } from '../review/measure/measure-keys'

export type PlanTool = 'point' | 'measure'

export interface PlanFocus {
  page: number
  x?: number
  y: number
  key: string
}

export interface PlanMarks {
  focus: PlanFocus | null
  bring: (annotationId: string) => void
  arm: (tool: PlanTool) => void
  stepBack: () => boolean
  measureKey: (key: string) => boolean
  linkedLocus: ReturnType<typeof readDocumentLocus>
}

export function usePlanMarks({
  documentId,
  review,
  calibration,
  enabled,
  addressedWithoutDocument,
  measures,
}: {
  documentId: string
  review: DocumentReview
  calibration: Pick<ReviewCalibration, 'setting' | 'back'>
  enabled: boolean
  addressedWithoutDocument: boolean
  measures: boolean
}): PlanMarks {
  const [focus, setFocus] = useState<PlanFocus | null>(null)
  const { annotations, draft, load, select, selectedId, setDraft, setTool, tape, tool } = review

  const show = useCallback(
    (annotation: AnnotationView) => {
      setDraft(null)
      select(annotation.id)
      if (annotation.onCurrentRevision || isGhostMark(annotation, documentId)) {
        setFocus({ page: annotation.page, y: annotation.y + (annotation.h ?? 0) / 2, key: `${annotation.id}:${Date.now()}` })
      }
    },
    [documentId, select, setDraft]
  )
  const bring = useCallback(
    (annotationId: string) => {
      const target = annotations.find((annotation) => annotation.id === annotationId)
      if (target) show(target)
    },
    [annotations, show]
  )

  const { setMode, clear, canFinish, finish, points, undo } = tape
  const arm = useCallback(
    (next: PlanTool) => {
      setDraft(null)
      select(null)
      if (tool === next) {
        setTool('select')
        return
      }
      if (next === 'measure') setMode('drawn')
      setTool(next)
    },
    [select, setDraft, setMode, setTool, tool]
  )

  const { setting, back } = calibration
  const stepBack = useCallback((): boolean => {
    if (setting) back()
    else if (draft) setDraft(null)
    else if (tapeInHand(review)) clear()
    else if (tool !== 'select') setTool('select')
    else if (selectedId) select(null)
    else return false
    return true
  }, [back, clear, draft, review, select, selectedId, setDraft, setTool, setting, tool])

  const measureKey = useCallback(
    (key: string): boolean => {
      if (tool !== 'measure') return false
      if (key === 'Enter' && canFinish) finish()
      else if ((key === 'Backspace' || key === 'Delete') && points.length > 0) undo()
      else return false
      return true
    },
    [canFinish, finish, points.length, tool, undo]
  )

  const searchParams = useSearchParams()
  const link = readReviewParams(searchParams)
  const linkedLocus = readDocumentLocus(searchParams, documentId)
  const addressed = link.open && (link.documentId === documentId || (link.documentId === null && addressedWithoutDocument))
  const linkKey = addressed
    ? [link.annotationId, link.tool, link.spot && `${link.spot.page}:${link.spot.x}:${link.spot.y}`].join('|')
    : null
  const handled = useRef<string | null>(null)
  useEffect(() => {
    if (!enabled || linkKey === null || handled.current === linkKey) return
    if (link.annotationId) {
      if (load !== 'ready') return
      handled.current = linkKey
      bring(link.annotationId)
      return
    }
    handled.current = linkKey
    if (link.spot) setFocus({ page: link.spot.page, x: link.spot.x, y: link.spot.y, key: `spot:${linkKey}` })
    if (link.tool === 'point' || link.tool === 'region') setTool(link.tool)
    else if (link.tool === 'measure' && measures) arm('measure')
  }, [enabled, linkKey, link.annotationId, link.spot, link.tool, load, bring, setTool, arm, measures])

  return { focus, bring, arm, stepBack, measureKey, linkedLocus }
}

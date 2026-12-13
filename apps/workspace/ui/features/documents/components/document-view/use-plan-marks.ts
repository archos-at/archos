'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { isGhostMark, type AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import type { ReviewCalibration } from '../../hooks/use-review-calibration'
import { readDocumentLocus } from '../../lib/document-locus'
import { hrefWithParams, readReviewParams, setReviewParams, type ReviewParams } from '../../lib/open-review'
import { tapeInHand } from '../review/measure/measure-keys'
import { draftInTheWay, useDraftWritten } from '../review/thread-card/draft-written'

export type PlanTool = 'point' | 'measure' | 'room' | 'ask'
/** Where a step back was asked for: on the plan, or in the empty chat field beside it, which leaves a written draft alone. */
export type StepFrom = 'plan' | 'chat'

const keyOf = (link: Pick<ReviewParams, 'annotationId' | 'tool' | 'spot'>): string =>
  [link.annotationId, link.tool, link.spot && `${link.spot.page}:${link.spot.x}:${link.spot.y}`].join('|')

export interface PlanFocus {
  page: number
  x?: number
  y: number
  key: string
  box?: [x0: number, y0: number, x1: number, y1: number]
  fill?: boolean
}

export interface PlanMarks {
  focus: PlanFocus | null
  bring: (annotationId: string) => void
  look: (spot: Omit<PlanFocus, 'key'>, key: string) => void
  arm: (tool: PlanTool) => void
  inHand: PlanTool | null
  stepBack: (from?: StepFrom) => boolean
  measureKey: (key: string) => boolean
  linkedLocus: ReturnType<typeof readDocumentLocus>
  linkedMark: string | null
  linkedChanges: boolean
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
  const look = useCallback((spot: Omit<PlanFocus, 'key'>, key: string) => setFocus({ ...spot, key: `${key}:${Date.now()}` }), [])

  const { setMode, clear, canFinish, finish, points, undo } = tape
  const inHand: PlanTool | null =
    tool === 'measure' ? (tape.mode === 'room' ? 'room' : 'measure') : tool === 'point' || tool === 'ask' ? tool : null
  const arm = useCallback(
    (next: PlanTool) => {
      setDraft(null)
      select(null)
      if (inHand === next) {
        setTool('select')
        return
      }
      if (next === 'point' || next === 'ask') {
        setTool(next)
        return
      }
      setMode(next === 'room' ? 'room' : 'drawn')
      setTool('measure')
    },
    [inHand, select, setDraft, setMode, setTool]
  )

  const { setting, back } = calibration
  const written = useDraftWritten(documentId)
  const stepBack = useCallback((from: StepFrom = 'plan'): boolean => {
    if (setting) back()
    else if (from === 'chat' && draftInTheWay(draft, written, null)) return false
    else if (draft) setDraft(null)
    else if (tapeInHand(review)) clear()
    else if (tool !== 'select') setTool('select')
    else if (selectedId && annotations.some((annotation) => annotation.id === selectedId)) select(null)
    else return false
    return true
  }, [annotations, back, clear, draft, review, select, selectedId, setDraft, setTool, setting, tool, written])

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
  const linkKey = addressed ? keyOf(link) : null
  const handled = useRef<string | null>(null)
  const moving = useRef<{ from: string; to: string | null } | null>(null)
  useEffect(() => {
    if (linkKey === null) {
      handled.current = null
      moving.current = null
      return
    }
    if (moving.current) {
      if (linkKey === moving.current.from) return
      const arrived = linkKey === moving.current.to
      moving.current = null
      if (arrived) {
        handled.current = linkKey
        return
      }
    }
    if (!enabled || handled.current === linkKey) return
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

  const router = useRouter()
  const pathname = usePathname()
  const seenSelection = useRef(selectedId)
  useEffect(() => {
    const changed = seenSelection.current !== selectedId
    seenSelection.current = selectedId
    if (!changed || !enabled || linkKey === null || moving.current || handled.current !== linkKey) return
    if (link.annotationId === selectedId) return
    const next = setReviewParams(
      new URLSearchParams(searchParams?.toString() ?? ''),
      { documentId, annotationId: selectedId },
      { withDocument: false }
    )
    moving.current = { from: linkKey, to: keyOf({ annotationId: selectedId, tool: null, spot: null }) }
    router.replace(hrefWithParams(pathname ?? '', next), { scroll: false })
  }, [enabled, linkKey, link.annotationId, selectedId, searchParams, documentId, pathname, router])

  const linkedMark = addressed ? link.annotationId : null
  const linkedChanges = addressed && link.changes
  return { focus, bring, look, arm, inHand, stepBack, measureKey, linkedLocus, linkedMark, linkedChanges }
}

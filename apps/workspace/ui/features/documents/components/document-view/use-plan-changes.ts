'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { AnnotationView } from '@/lib/annotations/types'
import type { ChangeView } from '@/lib/drawing-reviews/changes-wire'
import type { DocumentReview } from '../../hooks/use-document-review'
import {
  carriedHere,
  changePages,
  comparedSummary,
  listedChanges,
  type ChangePage,
  type ComparedSummary,
} from '../../lib/revision-change-list'
import type { PlanMarks } from './use-plan-marks'

/** How the change list came up: pressed open, or under a change mark pressed on the plan. */
export type ListFrom = 'chip' | 'details' | 'inbox' | 'mark'
/** Where a change was pressed: in the list, or its mark on the plan. */
export type ChangeFrom = 'list' | 'mark'

export interface PlanChanges {
  pages: ChangePage[]
  summary: ComparedSummary
  /** The newest Fassung shows what it changed; an older one, or one a newer Fassung replaced, shows nothing. */
  newest: boolean
  open: boolean
  selected: ChangeView | null
  carried: AnnotationView[]
  openList: (from: Exclude<ListFrom, 'mark'>) => void
  select: (id: string, from: ChangeFrom) => void
  close: () => void
  stepBack: () => boolean
  undoCarries: (marks: readonly AnnotationView[]) => Promise<boolean>
}

const NO_PAGES: ChangePage[] = []

export function usePlanChanges({
  documentId,
  review,
  look,
  replaced,
  beforeOpen,
}: {
  documentId: string
  review: Pick<DocumentReview, 'revisionChanges' | 'revisions' | 'annotations' | 'undoCarry'>
  look: PlanMarks['look']
  replaced: boolean
  beforeOpen: () => void
}): PlanChanges {
  const [listFrom, setListFrom] = useState<ListFrom | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  useEffect(() => {
    setListFrom(null)
    setSelectedId(null)
  }, [documentId])
  const open = listFrom !== null

  const newest = !replaced && review.revisions.isCurrent
  const response = review.revisionChanges.changes
  const pages = useMemo(() => (newest && response ? changePages(response) : NO_PAGES), [newest, response])
  const summary = useMemo(() => comparedSummary(pages), [pages])
  const changes = useMemo(() => listedChanges(pages), [pages])
  const selected = changes.find((change) => change.id === selectedId) ?? null
  const carried = useMemo(() => (newest ? carriedHere(review.annotations) : []), [newest, review.annotations])

  const openList = useCallback(
    (from: Exclude<ListFrom, 'mark'>) => {
      beforeOpen()
      setListFrom(from)
      setSelectedId(null)
    },
    [beforeOpen]
  )

  const select = useCallback(
    (id: string, from: ChangeFrom) => {
      const change = changes.find((one) => one.id === id)
      if (!change) return
      beforeOpen()
      setListFrom((shown) => shown ?? 'mark')
      setSelectedId(id)
      const box = change.newerBox
      look({ page: change.page, x: box.x + box.w / 2, y: box.y + box.h / 2 }, `change:${id}`)
      capturePosthog('revision_change_opened', {
        document_id: documentId,
        guard: change.guard ?? 'none',
        from,
        list_from: from === 'list' ? listFrom : null,
      })
    },
    [beforeOpen, changes, documentId, look, listFrom]
  )

  const close = useCallback(() => {
    setListFrom(null)
    setSelectedId(null)
  }, [])

  const stepBack = useCallback((): boolean => {
    if (selectedId !== null) {
      setSelectedId(null)
      return true
    }
    if (listFrom === null) return false
    setListFrom(null)
    return true
  }, [listFrom, selectedId])

  const { undoCarry } = review
  const undoCarries = useCallback(
    async (marks: readonly AnnotationView[]): Promise<boolean> => {
      const outcomes = await Promise.allSettled(marks.map((mark) => undoCarry(mark)))
      return outcomes.every((outcome) => outcome.status === 'fulfilled')
    },
    [undoCarry]
  )

  return { pages, summary, newest, open, selected, carried, openList, select, close, stepBack, undoCarries }
}

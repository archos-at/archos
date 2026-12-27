'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { AnnotationView } from '@/lib/annotations/types'
import type { RoomPageView } from '@/lib/document-rooms/wire'
import type { ChangeView } from '@/lib/drawing-reviews/changes-wire'
import type { DocumentReview } from '../../hooks/use-document-review'
import { placedPages } from '../../lib/change-words'
import {
  carriedHere,
  changePages,
  comparedSummary,
  listedChanges,
  type ChangePage,
  type ComparedSummary,
} from '../../lib/revision-change-list'
import { isSettlingStatus } from '../document-status'
import type { PlanMarks } from './use-plan-marks'

/** How the change list came up: pressed open, or under a change mark pressed on the plan. */
export type ListFrom = 'chip' | 'details' | 'inbox' | 'mark'
/** Where a change was opened: in the list, its mark on the plan, or a link to the change item it was written as. */
export type ChangeFrom = 'list' | 'mark' | 'link'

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
  dismiss: () => void
  stepBack: () => boolean
  undoCarries: (marks: readonly AnnotationView[]) => Promise<boolean>
}

const NO_PAGES: ChangePage[] = []

export function usePlanChanges({
  documentId,
  review,
  look,
  linkedMark,
  linkedChanges,
  replaced,
  fileStatus,
  beforeOpen,
  rooms,
}: {
  documentId: string
  review: Pick<DocumentReview, 'revisionChanges' | 'revisions' | 'annotations' | 'undoCarries'>
  rooms: readonly RoomPageView[]
  look: PlanMarks['look']
  linkedMark: string | null
  linkedChanges: boolean
  replaced: boolean
  fileStatus: string | null
  beforeOpen: () => void
}): PlanChanges {
  const [listFrom, setListFrom] = useState<ListFrom | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  useEffect(() => {
    setListFrom(null)
    setSelectedId(null)
  }, [documentId])
  const open = listFrom !== null
  const opener = useRef<HTMLElement | null>(null)
  const remember = useCallback(() => {
    const at = document.activeElement
    opener.current = at instanceof HTMLElement && at !== document.body ? at : null
  }, [])
  const giveFocusBack = useCallback(() => {
    const at = opener.current
    opener.current = null
    if (at?.isConnected) requestAnimationFrame(() => at.focus({ preventScroll: true }))
  }, [])

  const newest = !replaced && review.revisions.isCurrent
  const response = review.revisionChanges.changes
  const pages = useMemo(() => (newest && response ? placedPages(changePages(response), rooms) : NO_PAGES), [newest, response, rooms])
  const { awaiting } = review.revisionChanges
  const { overdue, reading, state, refresh } = review.revisionChanges
  const settling = isSettlingStatus(fileStatus)
  const wasSettling = useRef(settling)
  useEffect(() => {
    if (wasSettling.current && !settling) void refresh().catch(() => {})
    wasSettling.current = settling
  }, [settling, refresh])
  const unread = fileStatus === 'failed'
  const summary = useMemo(() => {
    const compared = comparedSummary(pages, response?.pagesCut)
    if (!newest) return compared
    if (overdue || (awaiting && unread)) return { ...compared, state: 'notCompared' as const }
    if (awaiting) return { ...compared, state: reading ? ('reading' as const) : ('pending' as const) }
    return state === 'pending' ? { ...compared, state: 'pending' as const } : compared
  }, [pages, response?.pagesCut, newest, overdue, awaiting, unread, reading, state])
  const changes = useMemo(() => listedChanges(pages), [pages])
  const selected = changes.find((change) => change.id === selectedId) ?? null
  const carried = useMemo(() => (newest ? carriedHere(review.annotations) : []), [newest, review.annotations])

  const openList = useCallback(
    (from: Exclude<ListFrom, 'mark'>) => {
      remember()
      beforeOpen()
      setListFrom(from)
      setSelectedId(null)
    },
    [beforeOpen, remember]
  )

  const select = useCallback(
    (id: string, from: ChangeFrom) => {
      const change = changes.find((one) => one.id === id)
      if (!change) return
      if (listFrom === null) remember()
      beforeOpen()
      setListFrom((shown) => shown ?? 'mark')
      setSelectedId(id)
      const box = change.newerBox
      look({ page: change.page, x: box.x + box.w / 2, y: box.y + box.h / 2, box: [box.x, box.y, box.x + box.w, box.y + box.h] }, `change:${id}`)
      capturePosthog('revision_change_opened', {
        document_id: documentId,
        guard: change.guard ?? 'none',
        from,
        list_from: from === 'list' ? listFrom : null,
      })
    },
    [beforeOpen, changes, documentId, look, listFrom, remember]
  )

  const reached = useRef<string | null>(null)
  useEffect(() => {
    if (linkedMark === null) reached.current = null
    if (linkedMark === null || reached.current === linkedMark) return
    const linked = changes.find((change) => change.annotationId === linkedMark)
    if (!linked) return
    reached.current = linkedMark
    select(linked.id, 'link')
  }, [linkedMark, changes, select])

  const listed = useRef<string | null>(null)
  useEffect(() => {
    if (!linkedChanges) listed.current = null
    if (!linkedChanges || listed.current === documentId || !newest || summary.state === 'none') return
    listed.current = documentId
    openList('inbox')
  }, [linkedChanges, documentId, newest, summary.state, openList])

  const close = useCallback(() => {
    setListFrom(null)
    setSelectedId(null)
  }, [])
  useEffect(() => {
    if (!newest) close()
  }, [newest, close])

  const dismiss = useCallback(() => {
    close()
    giveFocusBack()
  }, [close, giveFocusBack])

  const stepBack = useCallback((): boolean => {
    if (selected !== null) {
      setSelectedId(null)
      return true
    }
    if (listFrom === null) return false
    close()
    giveFocusBack()
    return true
  }, [close, giveFocusBack, listFrom, selected])

  const { undoCarries: undo } = review
  const undoCarries = useCallback(
    async (marks: readonly AnnotationView[]): Promise<boolean> => (await undo(marks)).failed === 0,
    [undo]
  )

  return { pages, summary, newest, open, selected, carried, openList, select, close, dismiss, stepBack, undoCarries }
}

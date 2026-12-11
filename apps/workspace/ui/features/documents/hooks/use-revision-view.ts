'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import { readSheetRevision } from '@/lib/documents/sheet-revisions-client'
import type { SheetRevision, SheetRevisionView } from '@/lib/documents/sheet-revisions-wire'
import { documentFileUrl, documentVersionFileUrl } from '@/lib/documents/urls'
import { asTheyStood, CURRENT_MODE, OLDER_MODE, type RevisionMode } from '../lib/sheet-revisions'
import { useSheetRevisions } from './use-sheet-revisions'

type Opened = { documentId: string; versionId: string; view: SheetRevisionView | null; failed: boolean }

export interface RevisionView {
  revisions: SheetRevision[] | null
  listFailed: boolean
  listLoading: boolean
  /** The revision on the stage: the opened one, else the current one. */
  shown: SheetRevision | null
  current: SheetRevision | null
  isCurrent: boolean
  mode: RevisionMode
  /** That older revision's review and items as they stood; null on the current revision or while read. */
  view: SheetRevisionView | null
  openFailed: boolean
  fileUrl: string
  /** The items the panel and the pins show: the sheet's own on the current revision, those of that time on an older one. */
  items: (annotations: readonly AnnotationView[]) => readonly AnnotationView[]
  openRevision: (versionId: string) => void
  backToCurrent: () => void
  reload: () => Promise<void>
}

export function useRevisionView(documentId: string, { enabled = true }: { enabled?: boolean } = {}): RevisionView {
  const { revisions, failed: listFailed, loading: listLoading, reload } = useSheetRevisions(documentId, { enabled })
  const [opened, setOpened] = useState<Opened | null>(null)
  const ticket = useRef(0)

  useEffect(() => {
    ticket.current += 1
    setOpened(null)
  }, [documentId])

  const current = revisions?.find((revision) => revision.current) ?? null
  const mine = opened?.documentId === documentId ? opened : null
  const older = mine && mine.versionId !== current?.versionId ? mine : null
  const shown = (older && revisions?.find((revision) => revision.versionId === older.versionId)) ?? older?.view?.revision ?? current

  const openRevision = useCallback(
    (versionId: string) => {
      const run = ++ticket.current
      if (versionId === current?.versionId) {
        setOpened(null)
        return
      }
      setOpened({ documentId, versionId, view: null, failed: false })
      readSheetRevision(documentId, versionId)
        .then((view) => {
          if (run === ticket.current) setOpened({ documentId, versionId, view, failed: false })
        })
        .catch(() => {
          if (run === ticket.current) setOpened({ documentId, versionId, view: null, failed: true })
        })
    },
    [documentId, current?.versionId]
  )

  const backToCurrent = useCallback(() => {
    ticket.current += 1
    setOpened(null)
  }, [])

  const view = older?.view ?? null
  const items = useCallback((annotations: readonly AnnotationView[]) => (view ? asTheyStood(annotations, view) : annotations), [view])

  return useMemo(
    () => ({
      revisions,
      listFailed,
      listLoading,
      shown,
      current,
      isCurrent: older === null,
      mode: older ? OLDER_MODE : CURRENT_MODE,
      view,
      openFailed: older?.failed ?? false,
      fileUrl: older ? documentVersionFileUrl(documentId, older.versionId) : documentFileUrl(documentId),
      items,
      openRevision,
      backToCurrent,
      reload,
    }),
    [revisions, listFailed, listLoading, shown, current, older, view, documentId, items, openRevision, backToCurrent, reload]
  )
}

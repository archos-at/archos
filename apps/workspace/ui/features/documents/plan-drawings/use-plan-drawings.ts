'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { copyDrawingsHere, deleteDrawing, readDrawings, saveDrawing } from '@/lib/plan-drawings/client'
import type { DrawingsResponse, DrawingView, DrawnVersion, StoredElement } from '@/lib/plan-drawings/wire'
import type { DocumentRoom } from '../hooks/use-document-room'

const NONE: readonly DrawingView[] = []

export interface PlanDrawings {
  documentId: string | null
  /** Whether anybody drew on this plan or on one it replaced. */
  any: boolean
  shown: boolean
  setShown: (shown: boolean) => void
  mayDraw: boolean
  versions: readonly DrawnVersion[]
  current: readonly DrawingView[]
  older: readonly DrawingView[]
  olderShown: ReadonlySet<string>
  showOlder: (version: DrawnVersion, shown: boolean) => Promise<void>
  page: number | null
  draw: (page: number) => void
  stop: () => void
  save: (elements: readonly StoredElement[]) => Promise<void>
  copy: (version: DrawnVersion) => Promise<number>
  remove: (drawingId: string) => Promise<void>
}

/** Keeps each drawing that did not change as the object it was, so its picture is not made again. */
export function keptSame(was: readonly DrawingView[], now: readonly DrawingView[]): DrawingView[] {
  const before = new Map(was.map((drawing) => [drawing.id, drawing]))
  return now.map((drawing) => {
    const same = before.get(drawing.id)
    return same && same.revision === drawing.revision ? { ...drawing, elements: same.elements } : drawing
  })
}

export const ownOn = (drawings: readonly DrawingView[], page: number): DrawingView[] => drawings.filter((drawing) => drawing.mine && drawing.page === page)

/** The drawings on a plan: its current version's, those of older versions somebody switched on, and the page being drawn on. */
export function usePlanDrawings(documentId: string, { enabled, room }: { enabled: boolean; room: Pick<DocumentRoom, 'onDrawingsChanged'> }): PlanDrawings {
  const [read, setRead] = useState<DrawingsResponse | null>(null)
  const [olderRead, setOlderRead] = useState<ReadonlyMap<string, readonly DrawingView[]>>(new Map())
  const [shown, setShown] = useState(true)
  const [page, setPage] = useState<number | null>(null)
  const ticket = useRef(0)

  const reload = useCallback(async () => {
    const mine = ++ticket.current
    const answer = await readDrawings(documentId)
    if (mine === ticket.current) setRead((was) => ({ ...answer, drawings: keptSame(was?.drawings ?? NONE, answer.drawings) }))
  }, [documentId])

  useEffect(() => {
    setOlderRead(new Map())
    setPage(null)
  }, [enabled, reload])

  useEffect(() => {
    if (!enabled) return
    const quietly = () => void reload().catch(() => undefined)
    quietly()
    return room.onDrawingsChanged(quietly)
  }, [enabled, reload, room])

  const mine = enabled && read?.documentId === documentId ? read : null
  const current = mine?.drawings ?? NONE

  const showOlder = useCallback(async (version: DrawnVersion, isShown: boolean) => {
    if (isShown) {
      const answer = await readDrawings(version.documentId, version.versionId)
      setOlderRead((was) => new Map(was).set(version.versionId, answer.drawings))
      setShown(true)
      return
    }
    setOlderRead((was) => new Map([...was].filter(([id]) => id !== version.versionId)))
  }, [])

  const save = useCallback(
    async (elements: readonly StoredElement[]) => {
      if (!mine?.versionId || page === null) return
      const replaces = ownOn(mine.drawings, page).map(({ id, revision }) => ({ id, revision }))
      await saveDrawing(documentId, { versionId: mine.versionId, page, elements, replaces })
      await reload()
      setPage(null)
      setShown(true)
    },
    [documentId, mine, page, reload]
  )
  const copy = useCallback(
    async (version: DrawnVersion) => {
      const { copied } = await copyDrawingsHere(documentId, { from: { documentId: version.documentId, versionId: version.versionId } })
      await reload()
      return copied
    },
    [documentId, reload]
  )
  const remove = useCallback(
    async (drawingId: string) => {
      await deleteDrawing(documentId, drawingId)
      await reload()
    },
    [documentId, reload]
  )
  const draw = useCallback((at: number) => setPage(at), [])
  const stop = useCallback(() => setPage(null), [])

  return useMemo(
    () => ({
      documentId: mine?.documentId ?? null,
      any: (mine?.versions.length ?? 0) > 0,
      shown,
      setShown,
      mayDraw: mine?.mayDraw ?? false,
      versions: mine?.versions ?? [],
      current,
      older: [...olderRead.values()].flat(),
      olderShown: new Set(olderRead.keys()),
      showOlder,
      page,
      draw,
      stop,
      save,
      copy,
      remove,
    }),
    [mine, shown, current, olderRead, showOlder, page, draw, stop, save, copy, remove]
  )
}

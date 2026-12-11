'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { documentRoomsCopy } from '@/i18n/namespaces/document-rooms'
import { capturePosthog } from '@/lib/analytics/posthog'
import { downloadFetched } from '@/lib/browser-download'
import {
  correctRoom,
  listRoomPages,
  readRoomPage,
  revertRoomCorrection,
  roomsExportHref,
  RoomsRequestError,
} from '@/lib/document-rooms/client'
import { NO_ROOM_TOTALS } from '@/lib/document-rooms/room-facts'
import type {
  RoomPageView,
  RoomsListResponse,
  RoomTotals,
  RoomView,
} from '@/lib/document-rooms/wire'
import type { DocumentReview } from '../../hooks/use-document-review'
import { boundsOf, scaleDoubt, type ScaleDoubt } from '../../lib/plan-rooms'
import type { PlanFocus } from './use-plan-marks'

const POLL_MS = 3000
const POLL_TRIES = 40
const SEE_AFTER_MS = 400
const TABLE_PAGES = 20
const SURE: ScaleDoubt = { kind: 'sure' }

export type RoomOpenedFrom = 'plan' | 'table' | 'details'
type TableFrom = 'card' | 'details'

export type RoomCorrector =
  { kind: 'you' } | { kind: 'carried' } | { kind: 'named'; name: string } | { kind: 'unnamed' }

export interface PlanRooms {
  enabled: boolean
  canCorrect: boolean
  pages: readonly RoomPageView[]
  totals: RoomTotals
  pageOf: (page: number) => RoomPageView | null
  see: (page: number) => void
  selected: RoomView | null
  select: (room: RoomView | null) => void
  close: () => void
  show: (room: RoomView, row?: HTMLElement | null) => void
  focus: PlanFocus | null
  saving: string | null
  correct: (room: RoomView, points: [number, number][]) => void
  undo: (room: RoomView) => void
  doubtOn: (page: number) => ScaleDoubt
  valueShown: boolean
  table: { open: boolean; loading: boolean; more: boolean }
  openTable: (from: TableFrom) => void
  closeTable: () => void
  loadMore: () => void
  exporting: boolean
  exportList: () => void
  correctedBy: (room: RoomView) => RoomCorrector | null
  stepBack: () => boolean
}

type Reviewing = Pick<DocumentReview, 'tool' | 'draft' | 'selectedId' | 'select' | 'setDraft'>

const aborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

export function usePlanRooms({
  documentId,
  enabled,
  review,
  calibrations,
  me,
  narrow,
  details,
  planFocus,
  dropFrame = () => {},
}: {
  documentId: string
  enabled: boolean
  review: Reviewing
  calibrations: readonly { id: string }[]
  me: string | null
  narrow: boolean
  details: (open: boolean) => void
  planFocus: PlanFocus | null
  dropFrame?: () => void
}): PlanRooms {
  const t = useTranslations(documentRoomsCopy)
  const [pages, setPages] = useState<ReadonlyMap<number, RoomPageView>>(new Map())
  const [totals, setTotals] = useState<RoomTotals>(NO_ROOM_TOTALS)
  const [canCorrect, setCanCorrect] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focus, setFocus] = useState<PlanFocus | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [tableOpen, setTableOpen] = useState(false)
  const [tableFrom, setTableFrom] = useState<TableFrom>('details')
  const [tableLoading, setTableLoading] = useState(false)
  const [cursor, setCursor] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const version = useRef<string | null>(null)
  const seen = useRef(new Set<number>())
  const settling = useRef(new Set<number>())
  const lastSeen = useRef<number | null>(null)
  const seeing = useRef<ReturnType<typeof setTimeout> | null>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const controller = useRef<AbortController | null>(null)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())

  const reset = useCallback(() => {
    controller.current?.abort()
    controller.current = new AbortController()
    timers.current.forEach(clearTimeout)
    timers.current.clear()
    if (seeing.current) clearTimeout(seeing.current)
    seeing.current = null
    seen.current = new Set()
    settling.current = new Set()
    lastSeen.current = null
    version.current = null
    returnTo.current = null
    setPages(new Map())
    setTotals(NO_ROOM_TOTALS)
    setSelectedId(null)
    setFocus(null)
    setTableOpen(false)
    setCursor(null)
  }, [])
  useLayoutEffect(() => {
    reset()
    const running = controller.current
    const pending = timers.current
    return () => {
      running?.abort()
      pending.forEach(clearTimeout)
      if (seeing.current) clearTimeout(seeing.current)
    }
  }, [documentId, reset])

  const take = useCallback((answer: RoomsListResponse) => {
    setCanCorrect(answer.canCorrect)
    setTotals(answer.totals)
    setPages((current) => {
      const fresh = answer.versionId !== version.current
      version.current = answer.versionId
      const next = new Map(fresh ? [] : current)
      for (const page of answer.pages) next.set(page.page, page)
      return next
    })
  }, [])

  const settle = useCallback(
    async (page: number, tries = 0): Promise<void> => {
      const signal = controller.current?.signal
      settling.current.add(page)
      try {
        const listed = await listRoomPages(documentId, { page }, { signal })
        if (listed.versionId === null) return
        take(listed)
        let view = listed.pages.find((shown) => shown.page === page) ?? null
        if (!view || view.stale || view.state === 'failed') {
          const read = await readRoomPage(documentId, page, { signal })
          take(read)
          view = read.pages.find((shown) => shown.page === page) ?? null
        }
        if (view?.state !== 'reading' || tries >= POLL_TRIES) {
          settling.current.delete(page)
          return
        }
        const timer = setTimeout(() => {
          timers.current.delete(timer)
          void settle(page, tries + 1)
        }, POLL_MS)
        timers.current.add(timer)
      } catch (error) {
        settling.current.delete(page)
        if (!aborted(error)) seen.current.delete(page)
      }
    },
    [documentId, take]
  )

  const see = useCallback(
    (page: number) => {
      lastSeen.current = page
      if (seeing.current) clearTimeout(seeing.current)
      seeing.current = null
      if (!enabled) return
      seeing.current = setTimeout(() => {
        seeing.current = null
        if (lastSeen.current !== page || seen.current.has(page) || settling.current.has(page))
          return
        seen.current.add(page)
        void settle(page)
      }, SEE_AFTER_MS)
    },
    [enabled, settle]
  )
  useEffect(() => {
    if (enabled && lastSeen.current !== null) see(lastSeen.current)
  }, [enabled, see])

  const calibrationKey = calibrations.map((entry) => entry.id).join(',')
  const knownKey = useRef(calibrationKey)
  useEffect(() => {
    if (knownKey.current === calibrationKey) return
    knownKey.current = calibrationKey
    seen.current = new Set()
    if (lastSeen.current !== null) see(lastSeen.current)
  }, [calibrationKey, see])

  const list = useMemo(() => [...pages.values()].sort((a, b) => a.page - b.page), [pages])
  const pageOf = useCallback((page: number) => pages.get(page) ?? null, [pages])
  const selected = useMemo(() => {
    if (!selectedId) return null
    for (const page of pages.values()) {
      const found = page.rooms.find((room) => room.id === selectedId)
      if (found) return found
    }
    return null
  }, [pages, selectedId])

  const { tool, draft, selectedId: markId, select: selectMark, setDraft } = review
  useEffect(() => {
    if (tool !== 'select' || draft || markId) setSelectedId(null)
  }, [tool, draft, markId])

  const planFocusKey = planFocus?.key ?? null
  useEffect(() => {
    setFocus(null)
  }, [planFocusKey])

  const giveFocusBack = useCallback(() => {
    const row = returnTo.current
    returnTo.current = null
    if (row?.isConnected) {
      row.focus()
      return
    }
    const active = document.activeElement
    const view = active instanceof Element ? active.closest('[data-testid="document-view"]') : null
    ;(view ?? document).querySelector<HTMLElement>('[data-testid="pdf-scroll"]')?.focus()
  }, [])

  const opened = useCallback(
    (room: RoomView, from: RoomOpenedFrom) => {
      setDraft(null)
      selectMark(null)
      dropFrame()
      setSelectedId(room.id)
      if (narrow) details(false)
      capturePosthog('document_room_opened', { from, document_id: documentId, page: room.page })
    },
    [details, documentId, dropFrame, narrow, selectMark, setDraft]
  )
  const select = useCallback(
    (room: RoomView | null) => {
      if (!room) setSelectedId(null)
      else if (room.id !== selectedId) {
        returnTo.current = null
        opened(room, 'plan')
      }
    },
    [opened, selectedId]
  )
  const close = useCallback(() => {
    setSelectedId(null)
    giveFocusBack()
  }, [giveFocusBack])
  const show = useCallback(
    (room: RoomView, row: HTMLElement | null = null) => {
      returnTo.current = row
      opened(room, tableFrom === 'card' ? 'table' : 'details')
      if (room.points.length >= 3) {
        const { x, y, w, h } = boundsOf(room.points)
        setFocus({ page: room.page, x: x + w / 2, y: y + h / 2, key: `room:${room.id}:${Date.now()}` })
      }
    },
    [opened, tableFrom]
  )

  const replace = useCallback((room: RoomView) => {
    setPages((current) => {
      const page = current.get(room.page)
      if (!page) return current
      return new Map(current).set(room.page, { ...page, rooms: page.rooms.map((held) => (held.id === room.id ? room : held)) })
    })
  }, [])
  const reload = useCallback(
    async (page: number) => {
      try {
        take(await listRoomPages(documentId, { page }, { signal: controller.current?.signal }))
      } catch {
        // The row stays as it was; the next look at the page reads it again.
      }
    },
    [documentId, take]
  )
  const refused = useCallback(
    async (room: RoomView, error: unknown, failed: string) => {
      if (error instanceof RoomsRequestError && error.status === 409) {
        replace(room)
        toast(t('card.changed'))
        await reload(room.page)
        return
      }
      replace(room)
      toast.error(failed)
    },
    [reload, replace, t]
  )
  const saved = useCallback(
    (room: RoomView) => {
      replace(room)
      void reload(room.page)
    },
    [reload, replace]
  )
  const correct = useCallback(
    (room: RoomView, points: [number, number][]) => {
      setSaving(room.id)
      replace({ ...room, points })
      correctRoom(documentId, room.id, { points, expectedRevision: room.revision })
        .then(({ room: next }) => saved(next))
        .catch((error: unknown) => refused(room, error, t('card.failed')))
        .finally(() => setSaving(null))
    },
    [documentId, refused, replace, saved, t]
  )
  const undo = useCallback(
    (room: RoomView) => {
      if (!room.correction) return
      setSaving(room.id)
      revertRoomCorrection(documentId, room.id, room.correction.id, room.revision)
        .then(({ room: next }) => saved(next))
        .catch((error: unknown) => refused(room, error, t('card.undoFailed')))
        .finally(() => setSaving(null))
    },
    [documentId, refused, saved, t]
  )

  const loadTable = useCallback(
    async (from: string | null) => {
      setTableLoading(true)
      try {
        const answer = await listRoomPages(documentId, { cursor: from, limit: TABLE_PAGES }, { signal: controller.current?.signal })
        take(answer)
        setCursor(answer.nextCursor)
      } catch {
        // What was read stays listed; the next open tries again.
      } finally {
        setTableLoading(false)
      }
    },
    [documentId, take]
  )
  const openTable = useCallback(
    (from: TableFrom) => {
      setTableFrom(from)
      setTableOpen(true)
      if (from === 'card') details(true)
      if (narrow) setSelectedId(null)
      void loadTable(null)
    },
    [details, loadTable, narrow]
  )
  const closeTable = useCallback(() => setTableOpen(false), [])
  const loadMore = useCallback(() => {
    if (cursor) void loadTable(cursor)
  }, [cursor, loadTable])

  const exportList = useCallback(() => {
    setExporting(true)
    void downloadFetched(roomsExportHref(documentId), 'rooms.xlsx').then((result) => {
      setExporting(false)
      if (!result.saved) toast.error(t('table.exportFailed'))
    })
  }, [documentId, t])

  const doubts = useMemo(() => new Map(list.map((page) => [page.page, scaleDoubt(page.rooms)] as const)), [list])
  const doubtOn = useCallback((page: number) => doubts.get(page) ?? SURE, [doubts])

  const correctedBy = useCallback(
    (room: RoomView): RoomCorrector | null => {
      const { correction } = room
      if (!correction) return null
      if (correction.carried) return { kind: 'carried' }
      if (correction.by === me) return { kind: 'you' }
      return correction.byName ? { kind: 'named', name: correction.byName } : { kind: 'unnamed' }
    },
    [me]
  )

  const stepBack = useCallback((): boolean => {
    if (!selectedId) return false
    close()
    return true
  }, [close, selectedId])

  return {
    enabled,
    canCorrect,
    pages: list,
    totals,
    pageOf,
    see,
    selected,
    select,
    close,
    show,
    focus,
    saving,
    correct,
    undo,
    doubtOn,
    valueShown: tableOpen || Boolean(selected?.measurement),
    table: { open: tableOpen, loading: tableLoading, more: cursor !== null },
    openTable,
    closeTable,
    loadMore,
    exporting,
    exportList,
    correctedBy,
    stepBack,
  }
}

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
import { roomBox, scaleDoubt, type ScaleDoubt } from '../../lib/plan-rooms'
import { movedMeasurement, useRoomMoves, type RoomMoves } from './room-moves'
import type { PlanFocus } from './use-plan-marks'

const POLL_MS = 3000
const POLL_TRIES = 40
const SEE_AFTER_MS = 400
const RETRY_SLACK_MS = 1000
const TABLE_PAGES = 20
const SURE: ScaleDoubt = { kind: 'sure' }

export type RoomOpenedFrom = 'plan' | 'table' | 'details'
type TableFrom = 'card' | 'details'

/** Where the focus lands once the table „Alle Räume“ on a card asked for has loaded: the card's room, else the table. */
export interface TableAim {
  room: string | null
  load: number
  loaded: boolean
}

export type RoomCorrector =
  { kind: 'you' } | { kind: 'carried' } | { kind: 'named'; name: string } | { kind: 'unnamed' }

export interface PlanRooms {
  enabled: boolean
  canCorrect: boolean
  pages: readonly RoomPageView[]
  totals: RoomTotals
  pageOf: (page: number) => RoomPageView | null
  see: (page: number) => void
  retry: (page: number) => void
  reading: ReadonlySet<number>
  selected: RoomView | null
  select: (room: RoomView | null) => void
  close: () => void
  show: (room: RoomView, row?: HTMLElement | null) => void
  focus: PlanFocus | null
  saving: string | null
  moves: RoomMoves
  correct: (room: RoomView, points: [number, number][]) => void
  undo: (room: RoomView) => void
  doubtOn: (page: number) => ScaleDoubt
  valueShown: boolean
  table: { open: boolean; loading: boolean; more: boolean; aim: TableAim | null }
  openTable: (from: TableFrom) => void
  closeTable: () => void
  dropAim: () => void
  loadMore: () => void
  exporting: boolean
  exportList: () => void
  correctedBy: (room: RoomView) => RoomCorrector | null
  stepBack: () => boolean
}

type Reviewing = Pick<DocumentReview, 'tool' | 'draft' | 'selectedId' | 'select' | 'setDraft'>

const aborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'
const due = (view: RoomPageView) => view.retryAt !== null && Date.parse(view.retryAt) <= Date.now()
const pageIn = (answer: RoomsListResponse, page: number) => answer.pages.find((shown) => shown.page === page) ?? null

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
  const [tableAim, setTableAim] = useState<TableAim | null>(null)
  const [tableLoadsOut, setTableLoadsOut] = useState(0)
  const tableLoads = useRef(0)
  const [cursor, setCursor] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [reading, setReading] = useState<ReadonlySet<number>>(new Set())
  const version = useRef<string | null>(null)
  const seen = useRef(new Set<number>())
  const settling = useRef(new Set<number>())
  const lastSeen = useRef<number | null>(null)
  const seeing = useRef<ReturnType<typeof setTimeout> | null>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const controller = useRef<AbortController | null>(null)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const again = useRef(new Set<number>())
  const retryTimer = useRef<{ page: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const armed = useRef<{ page: number; retryAt: string; firesAt: number; backoff: number } | null>(null)
  const presses = useRef(new Set<number>())
  const moves = useRoomMoves()

  const reset = useCallback(() => {
    controller.current?.abort()
    controller.current = new AbortController()
    timers.current.forEach(clearTimeout)
    timers.current.clear()
    retryTimer.current = null
    armed.current = null
    presses.current = new Set()
    if (seeing.current) clearTimeout(seeing.current)
    seeing.current = null
    seen.current = new Set()
    settling.current = new Set()
    again.current = new Set()
    version.current = null
    returnTo.current = null
    setPages(new Map())
    setTotals(NO_ROOM_TOTALS)
    setCanCorrect(false)
    setSelectedId(null)
    setFocus(null)
    setSaving(null)
    setTableOpen(false)
    setTableAim(null)
    setCursor(null)
    setReading(new Set())
    moves.hold(null)
  }, [moves])
  useLayoutEffect(() => {
    lastSeen.current = null
  }, [documentId])
  useLayoutEffect(() => {
    reset()
    const running = controller.current
    const pending = timers.current
    return () => {
      running?.abort()
      pending.forEach(clearTimeout)
      if (seeing.current) clearTimeout(seeing.current)
    }
  }, [documentId, enabled, reset])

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

  const dropRetry = useCallback(() => {
    if (!retryTimer.current) return
    clearTimeout(retryTimer.current.timer)
    timers.current.delete(retryTimer.current.timer)
    retryTimer.current = null
  }, [])

  const marked = useCallback((page: number, busy: boolean) => {
    setReading((current) => {
      if (current.has(page) === busy) return current
      const next = new Set(current)
      if (busy) next.add(page)
      else next.delete(page)
      return next
    })
  }, [])

  const retryWait = useCallback((page: number, retryAt: string): number => {
    const before = armed.current
    const refused = before?.page === page && before.retryAt === retryAt && Date.now() >= before.firesAt
    const wait = refused ? before.backoff * 2 : Math.max(POLL_MS, Date.parse(retryAt) - Date.now() + RETRY_SLACK_MS)
    armed.current = { page, retryAt, firesAt: Date.now() + wait, backoff: refused ? wait : POLL_MS }
    return wait
  }, [])

  const settle = useCallback(
    async (page: number, tries = 0, pressed = false): Promise<void> => {
      const signal = controller.current?.signal
      settling.current.add(page)
      try {
        let view: RoomPageView | null = null
        if (!pressed) {
          const listed = await listRoomPages(documentId, { page }, { signal })
          if (signal?.aborted) return
          if (listed.versionId === null) {
            settling.current.delete(page)
            return
          }
          take(listed)
          view = pageIn(listed, page)
        }
        if (pressed || !view || (view.state === 'failed' ? due(view) : view.stale)) {
          marked(page, true)
          const read = await readRoomPage(documentId, page, { signal, trigger: pressed ? 'retry' : 'opened' }).finally(() => {
            if (!signal?.aborted) marked(page, false)
          })
          if (signal?.aborted) return
          take(read)
          view = pageIn(read, page)
        }
        if (view?.state !== 'reading' || tries >= POLL_TRIES) {
          settling.current.delete(page)
          if (presses.current.delete(page) && view?.state === 'failed') {
            seen.current.add(page)
            void settle(page, 0, true)
          } else if (again.current.delete(page)) {
            seen.current.add(page)
            void settle(page)
          } else if (view?.state !== 'read') {
            seen.current.delete(page)
            if (view?.state === 'failed' && view.retryAt && lastSeen.current === page) {
              dropRetry()
              const timer = setTimeout(
                () => {
                  timers.current.delete(timer)
                  retryTimer.current = null
                  if (lastSeen.current !== page || settling.current.has(page)) return
                  seen.current.add(page)
                  void settle(page)
                },
                retryWait(page, view.retryAt)
              )
              timers.current.add(timer)
              retryTimer.current = { page, timer }
            }
          }
          return
        }
        const timer = setTimeout(() => {
          timers.current.delete(timer)
          void settle(page, tries + 1)
        }, POLL_MS)
        timers.current.add(timer)
      } catch (error) {
        settling.current.delete(page)
        if (aborted(error)) return
        seen.current.delete(page)
        if (pressed) toast.error(t('table.failed'))
        else if (presses.current.delete(page)) void settle(page, 0, true)
      }
    },
    [documentId, dropRetry, marked, retryWait, t, take]
  )

  const see = useCallback(
    (page: number) => {
      lastSeen.current = page
      if (retryTimer.current?.page !== page) dropRetry()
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
    [dropRetry, enabled, settle]
  )
  useEffect(() => {
    if (enabled && lastSeen.current !== null) see(lastSeen.current)
  }, [enabled, see])

  const retry = useCallback(
    (page: number) => {
      if (!enabled) return
      if (retryTimer.current?.page === page) dropRetry()
      seen.current.add(page)
      if (settling.current.has(page)) presses.current.add(page)
      else void settle(page, 0, true)
    },
    [dropRetry, enabled, settle]
  )

  const calibrationKey = calibrations.map((entry) => entry.id).join(',')
  const knownKey = useRef(calibrationKey)
  useEffect(() => {
    if (knownKey.current === calibrationKey) return
    knownKey.current = calibrationKey
    seen.current = new Set()
    again.current = new Set(settling.current)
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
      const { x, y, w, h } = roomBox(room)
      setFocus({ page: room.page, x: x + w / 2, y: y + h / 2, key: `room:${room.id}:${Date.now()}` })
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
    async (page: number, signal = controller.current?.signal) => {
      try {
        const answer = await listRoomPages(documentId, { page }, { signal })
        if (!signal?.aborted) take(answer)
      } catch {
        // The row stays as it was; the next look at the page reads it again.
      }
    },
    [documentId, take]
  )
  const refused = useCallback(
    async (room: RoomView, error: unknown, failed: string, signal?: AbortSignal) => {
      replace(room)
      if (error instanceof RoomsRequestError && error.status === 409) {
        toast(t('card.changed'))
        await reload(room.page, signal)
        return
      }
      toast.error(failed)
    },
    [reload, replace, t]
  )
  const write = useCallback(
    (room: RoomView, send: (signal?: AbortSignal) => Promise<{ room: RoomView }>, failed: string) => {
      const signal = controller.current?.signal
      setSaving(room.id)
      send(signal)
        .then(({ room: next }) => {
          if (signal?.aborted) return
          replace(next)
          void reload(next.page, signal)
        })
        .catch((error: unknown) => {
          if (!signal?.aborted) void refused(room, error, failed, signal)
        })
        .finally(() => {
          if (!signal?.aborted) setSaving(null)
        })
    },
    [refused, reload, replace]
  )
  const correct = useCallback(
    (room: RoomView, points: [number, number][]) => {
      replace({ ...room, points, measurement: movedMeasurement(room, points) })
      write(room, (signal) => correctRoom(documentId, room.id, { points, expectedRevision: room.revision }, { signal }), t('card.failed'))
    },
    [documentId, replace, t, write]
  )
  const undo = useCallback(
    (room: RoomView) => {
      const { correction } = room
      if (!correction) return
      write(room, (signal) => revertRoomCorrection(documentId, room.id, correction.id, room.revision, { signal }), t('card.undoFailed'))
    },
    [documentId, t, write]
  )

  const loadTable = useCallback(
    async (from: string | null) => {
      const signal = controller.current?.signal
      setTableLoadsOut((out) => out + 1)
      try {
        const answer = await listRoomPages(documentId, { cursor: from, limit: TABLE_PAGES }, { signal })
        if (signal?.aborted) return
        take(answer)
        setCursor(answer.nextCursor)
      } catch {
        // What was read stays listed; the next open tries again.
      } finally {
        setTableLoadsOut((out) => out - 1)
      }
    },
    [documentId, take]
  )
  const openTable = useCallback(
    (from: TableFrom) => {
      const load = ++tableLoads.current
      setTableFrom(from)
      setTableOpen(true)
      if (from === 'card') {
        setTableAim({ room: selectedId, load, loaded: false })
        details(true)
      }
      if (narrow) setSelectedId(null)
      void loadTable(null).then(() =>
        setTableAim((aim) => (aim?.load === load ? { ...aim, loaded: true } : aim))
      )
    },
    [details, loadTable, narrow, selectedId]
  )
  const closeTable = useCallback(() => {
    setTableOpen(false)
    setTableAim(null)
  }, [])
  const dropAim = useCallback(() => setTableAim(null), [])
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

  const doubts = useMemo(() => new Map(list.map((page) => [page.page, page.stale ? SURE : scaleDoubt(page.rooms)] as const)), [list])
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
    if (!selected) return false
    close()
    return true
  }, [close, selected])

  return {
    enabled,
    canCorrect,
    pages: list,
    totals,
    pageOf,
    see,
    retry,
    reading,
    selected,
    select,
    close,
    show,
    focus,
    saving,
    moves,
    correct,
    undo,
    doubtOn,
    valueShown: tableOpen || Boolean(selected?.measurement),
    table: { open: tableOpen, loading: tableLoadsOut > 0, more: cursor !== null, aim: tableAim },
    openTable,
    closeTable,
    dropAim,
    loadMore,
    exporting,
    exportList,
    correctedBy,
    stepBack,
  }
}

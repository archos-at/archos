'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { toast } from 'sonner'
import { PlanCheckDialog, type PlanCheckFile } from '@/features/plan-checks'
import { useLocale, useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import { cn } from '@/lib/utils'
import { askRegionOf, type CanvasAskState } from '../../../hooks/use-canvas-ask'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { RoomScheduleCheck } from '../../../hooks/use-room-schedule-check'
import { roomName } from '../../../lib/detected-rooms'
import { differenceNumbers } from '../../../lib/room-schedule-findings'
import { buildSnapIndex, snapPoint, type SnapIndex } from '../../../lib/sheet-snap'
import {
  boundsOf,
  exampleCorners,
  hitsWithin,
  roomAt,
  symbolAt,
  symbolCountOf,
  traceClose,
  traceDrag,
  traceShape,
  type PageSize,
  type ShareBox,
  type Trace,
} from '../../../lib/sheet-pointing'
import { sheetReadingOf, type SheetReading } from '../../../lib/sheet-reading'
import { formatRounded } from '../../../lib/tape-format'
import { useRevisionCompare } from '../../revision-compare'
import { reviewToast } from '../review-toaster'
import { CountCard, RoomCard, type PointedRoom } from './sheet-cards'
import { SheetDock, type SheetDockTool } from './sheet-dock'
import { SheetHint, useSheetHint } from './sheet-hint'
import { SheetPointer, type SheetPointerView } from './sheet-pointer'

const SNAP_RADIUS_PX = 12

type Pointed =
  | { kind: 'room'; page: number; index: number; at: PagePoint }
  | {
      kind: 'count'
      page: number
      at: PagePoint
      fallbackRoom: number | null
      corners: [PagePoint, PagePoint]
      what: string | null
      asked: boolean
      scope: ShareBox | null
      picking: boolean
      removed: ReadonlySet<number>
      kept: ReadonlySet<number>
      saved: boolean
    }

export interface SheetScreen {
  drawing: boolean
  reading: SheetReading
  dock: (touch: boolean) => JSX.Element
  hint: (touch: boolean) => ReactNode
  pageLayer: (page: number) => JSX.Element | null
  card: ReactNode
  pointedPage: number | null
  roomsLayer: boolean
  setRoomsLayer: (on: boolean) => void
  stepBack: () => boolean
  overlays: ReactNode
}

export function useSheetScreen({
  review,
  agent,
  open,
  page,
  documentName,
  projectId,
  planCheck,
  roomCheck,
  docked,
}: {
  review: DocumentReview
  agent: CanvasAskState
  open: boolean
  page: number
  documentName: string
  projectId: string | null
  planCheck: { projectId: string; file: PlanCheckFile } | null
  roomCheck: RoomScheduleCheck
  docked: boolean
}): SheetScreen {
  const t = useTranslations(sheetReviewCopy)
  const { locale } = useLocale()
  const { tape, rooms, tool, setTool, draft } = review
  const drawing = tape.available
  const [pointed, setPointed] = useState<Pointed | null>(null)
  const [trace, setTrace] = useState<Trace | null>(null)
  const [roomsLayer, setRoomsLayer] = useState(false)
  const [keptRooms, setKeptRooms] = useState<ReadonlySet<string>>(new Set())
  const [keeping, setKeeping] = useState(false)
  const [checkingOther, setCheckingOther] = useState(false)
  const [tallies, setTallies] = useState<Readonly<Record<number, Readonly<Record<string, number>>>>>({})
  const { openRevisionCompare, compareElement } = useRevisionCompare()

  const { load } = tape
  const { detect, phase: roomsPhase, page: roomsPage } = rooms
  useEffect(() => {
    if (!open || !drawing) return
    load(page)
    if (roomsPhase !== 'detecting' && roomsPage !== page) detect(page)
  }, [open, drawing, page, load, detect, roomsPhase, roomsPage])

  const targets = tape.targetsOf(page)
  const found = rooms.page === page ? rooms.found : null
  const reading = useMemo(
    () =>
      sheetReadingOf({
        rooms: found,
        roomsPhase: rooms.page === page ? rooms.phase : 'detecting',
        targets,
        symbols: Object.entries(tallies[page] ?? {}).map(([label, count]) => ({ label, count })),
      }),
    [found, rooms.page, rooms.phase, page, targets, tallies]
  )
  const scan = reading.state === 'read' && reading.scan

  const indexes = useRef(new Map<number, { from: unknown; index: SnapIndex }>())
  const snap = useCallback(
    (at: number, raw: PagePoint, size: PageSize): PagePoint => {
      const here = tape.targetsOf(at)
      if (!here) return raw
      let cached = indexes.current.get(at)
      if (!cached || cached.from !== here) {
        cached = { from: here, index: buildSnapIndex(here) }
        indexes.current.set(at, cached)
      }
      return snapPoint(cached.index, raw, size, SNAP_RADIUS_PX)?.at ?? raw
    },
    [tape]
  )

  const hadDraft = useRef(false)
  useEffect(() => {
    const has = Boolean(draft?.points)
    if (hadDraft.current && !has && tape.phase !== 'measuring') setTrace(null)
    hadDraft.current = has
  }, [draft, tape.phase])

  const measureTrace = useCallback(
    (next: Trace) => {
      setPointed(null)
      rooms.select(null)
      setTrace(next)
      tape.again({ page: next.page, shape: traceShape(next), points: next.points })
    },
    [rooms, tape]
  )

  const counted = pointed?.kind === 'count' && tape.mode === 'count' && tape.page === pointed.page ? tape : null
  const countView = counted?.count ? symbolCountOf(counted.count) : null
  const countSettled = counted ? counted.phase !== 'measuring' && counted.phase !== 'placing' : false
  useEffect(() => {
    if (pointed?.kind !== 'count' || !countSettled || pointed.asked) return
    if (countView && countView.hits.length > 1) return
    setPointed(pointed.fallbackRoom !== null ? { kind: 'room', page: pointed.page, index: pointed.fallbackRoom, at: pointed.at } : null)
    if (pointed.fallbackRoom !== null) rooms.select(pointed.fallbackRoom)
  }, [pointed, countSettled, countView, rooms])

  const recount = useCallback(
    (next: Extract<Pointed, { kind: 'count' }>) => {
      setPointed({ ...next, asked: true, removed: new Set(), kept: new Set(), saved: false })
      const area: PagePoint[] = next.scope ? exampleCorners(next.scope) : []
      if (next.what) tape.countAt(next.page, area, next.what)
      else tape.countAt(next.page, next.scope ? [...area, next.at] : next.corners)
    },
    [tape]
  )

  const clear = useCallback(() => {
    setPointed(null)
    rooms.select(null)
    if (tape.mode === 'count') tape.clear()
  }, [rooms, tape])

  const onClick = useCallback(
    (at: number, raw: PagePoint, size: PageSize) => {
      const closed = traceClose(trace, at, raw, size)
      if (closed) return measureTrace(closed)
      review.select(null)
      if (draft) review.setDraft(null)
      const roomHere = rooms.page === at ? roomAt(rooms.found, raw) : null
      const here = tape.targetsOf(at)
      const symbol = here ? symbolAt(here.segments, raw, size) : null
      if (symbol) {
        const corners = exampleCorners(symbol)
        setPointed({ kind: 'count', page: at, at: raw, fallbackRoom: roomHere, corners, what: null, asked: false, scope: null, picking: false, removed: new Set(), kept: new Set(), saved: false })
        rooms.select(null)
        tape.countAt(at, corners)
        return
      }
      if (tape.mode === 'count') tape.clear()
      if (roomHere !== null) {
        setPointed({ kind: 'room', page: at, index: roomHere, at: raw })
        rooms.select(roomHere)
        return
      }
      setPointed(null)
      rooms.select(null)
    },
    [trace, measureTrace, review, draft, rooms, tape]
  )

  const pointerHandlers = useMemo(
    () => ({
      onClick,
      onDrag: (at: number, from: PagePoint, to: PagePoint, size: PageSize) =>
        measureTrace(traceDrag(trace, at, snap(at, from, size), snap(at, to, size), size)),
      onScope: (at: number, box: ShareBox) => {
        if (pointed?.kind !== 'count' || pointed.page !== at) return
        recount({ ...pointed, scope: box, picking: false })
      },
      onSelectRoom: (at: number, index: number) => {
        const room = rooms.found?.rooms[index]
        setPointed({ kind: 'room', page: at, index, at: room?.labelAt ?? [0.5, 0.5] })
        rooms.select(index)
      },
    }),
    [onClick, measureTrace, trace, snap, rooms, pointed, recount]
  )

  const roomOf = (index: number): PointedRoom | null => {
    const room = rooms.found?.rooms[index]
    if (!room) return null
    const [first, ...rest] = room.stamp
    const label = room.label ?? (rest.length > 0 ? first : null)
    const name = room.name ?? (rest.length > 0 ? rest.join(' ') : roomName(room, index, (n) => `${t('layers.rooms')} ${n}`))
    return { name, number: label && label !== name ? label : null, measurement: room.measurement ?? null, printedArea: room.printedArea, scan, open: room.points.length === 0 }
  }

  const keepRoom = async (index: number, name: string) => {
    setKeeping(true)
    try {
      const kept = await rooms.keep([{ index, body: name }])
      if (kept && kept.kept > 0) {
        setKeptRooms((current) => new Set(current).add(`${rooms.page}:${index}`))
        toast(t('room.keptToast', { name }), reviewToast())
      } else toast.error(t('room.keepFailed'), reviewToast())
    } catch {
      toast.error(t('room.keepFailed'), reviewToast())
    } finally {
      setKeeping(false)
    }
  }

  const askRoom = (at: number, index: number) => {
    const room = rooms.found?.rooms[index]
    if (!room) return
    const [x, y, w, h] = room.points.length > 0 ? boundsOf(room.points) : [room.labelAt[0] - 0.05, room.labelAt[1] - 0.05, 0.1, 0.1]
    setPointed(null)
    agent.compose(askRegionOf({ page: at, x, y, w, h }))
  }

  const kindLabel = (kind: string) => t(`count.kinds.${kind}` as 'count.kinds.other')
  const countLabel = countView ? (countView.kind ? kindLabel(countView.kind) : countView.lookedFor) : null
  const hits = pointed?.kind === 'count' && countView ? hitsWithin(countView, pointed.scope, pointed.removed, pointed.kept) : []
  const hintShown = useSheetHint(pointed?.kind === 'room' || (pointed?.kind === 'count' && countSettled && hits.length > 1) || Boolean(trace && tape.reading))
  const hint = (touch: boolean): ReactNode =>
    drawing && hintShown && tool === 'select' && !pointed && !trace ? (
      <div className={cn('pointer-events-none absolute inset-x-3 z-30 flex justify-center', touch ? 'bottom-[8.75rem]' : 'bottom-16')}>
        <SheetHint touch={touch} />
      </div>
    ) : null
  const talliedPage = pointed?.kind === 'count' && countSettled && !pointed.scope && countLabel ? pointed.page : null
  const talliedCount = hits.filter((hit) => hit.sure).length
  useEffect(() => {
    if (talliedPage === null || !countLabel) return
    setTallies((current) =>
      current[talliedPage]?.[countLabel] === talliedCount ? current : { ...current, [talliedPage]: { ...current[talliedPage], [countLabel]: talliedCount } }
    )
  }, [talliedPage, countLabel, talliedCount])
  const keepCount = async () => {
    if (pointed?.kind !== 'count' || !countView || !review.create) return
    const [x, y, w, h] = countView.example
    const label = countLabel ?? t('count.symbol')
    await review.create({ kind: 'hint', body: t('count.keptBody', { label, count: hits.length }) }, { page: pointed.page, shape: 'region', x, y, w, h, points: null })
    setPointed((current) => (current?.kind === 'count' ? { ...current, saved: true } : current))
    toast(t('count.kept'), reviewToast())
  }

  const card: ReactNode = (() => {
    if (!pointed) return null
    if (pointed.kind === 'room') {
      const room = roomOf(pointed.index)
      if (!room) return null
      return (
        <RoomCard
          room={room}
          kept={keptRooms.has(`${pointed.page}:${pointed.index}`)}
          keeping={keeping}
          onKeep={rooms.canKeep && room.measurement ? () => void keepRoom(pointed.index, [room.number, room.name].filter(Boolean).join(' ')) : null}
          onAsk={agent.available ? () => askRoom(pointed.page, pointed.index) : null}
          onClose={clear}
        />
      )
    }
    return (
      <CountCard
        label={countLabel}
        suggestions={(countView?.suggestions ?? []).filter((each) => each.kind !== countView?.kind).map((each) => ({ kind: each.kind, found: each.found, label: kindLabel(each.kind) }))}
        onSuggestion={(kind) => recount({ ...pointed, what: kind })}
        hits={hits}
        scope={pointed.picking ? 'picking' : pointed.scope ? 'area' : 'sheet'}
        scan={scan}
        counting={!countSettled}
        kept={pointed.saved}
        onScope={(scope) => (scope === 'picking' || !pointed.scope ? setPointed({ ...pointed, picking: scope === 'picking' }) : recount({ ...pointed, picking: false, scope: null }))}
        onKeepUnsure={(index) => setPointed({ ...pointed, kept: new Set(pointed.kept).add(index) })}
        onRemoveUnsure={(index) => {
          setPointed({ ...pointed, removed: new Set(pointed.removed).add(index) })
          toast(t('count.removed'), reviewToast())
        }}
        onKeep={review.canAnnotate ? () => void keepCount() : null}
        onClose={clear}
      />
    )
  })()

  const numbers = differenceNumbers(roomCheck.items)
  const differencesOn = (at: number) =>
    roomCheck.items.flatMap((item) => {
      const number = numbers.get(item.key)
      return number && item.plan && item.plan.page === at && item.plan.source === review.documentId
        ? [{ number, box: item.plan.box as ShareBox, active: item.key === roomCheck.activeKey }]
        : []
    })

  const pageLayer = (at: number): JSX.Element | null => {
    if (!drawing || tool !== 'select') return null
    const view: SheetPointerView = {
      rooms: rooms.page === at ? rooms.found : null,
      showRooms: roomsLayer,
      selectedRoom: pointed?.kind === 'room' && pointed.page === at ? pointed.index : null,
      hits: pointed?.kind === 'count' && pointed.page === at ? hits : [],
      scope: pointed?.kind === 'count' && pointed.page === at ? pointed.scope : null,
      picking: pointed?.kind === 'count' && pointed.page === at && pointed.picking,
      trace,
      value: trace && tape.reading && tape.page === trace.page ? formatRounded(tape.reading, locale) : null,
      differences: differencesOn(at),
    }
    return (
      <SheetPointer
        page={at}
        view={view}
        on={pointerHandlers}
        card={!docked && pointed && pointed.page === at ? { at: pointed.at, node: card } : null}
      />
    )
  }

  const older = review.revision?.replaces[0] ?? null
  const dockTool: SheetDockTool | null = tool === 'select' ? 'select' : tool === 'point' ? 'comment' : tool === 'ask' ? 'ask' : null
  const dock = (touch: boolean) => (
    <SheetDock
      touch={touch}
      tool={dockTool}
      onTool={(next) => {
        clear()
        setTool(next === 'comment' ? (tool === 'point' ? 'select' : 'point') : next === 'ask' ? (tool === 'ask' ? 'select' : 'ask') : 'select')
      }}
      canComment={review.canAnnotate}
      canAsk={agent.available && review.canAnnotate}
      compare={{
        older: older ? { name: older.filename, onPick: () => openRevisionCompare(older, { id: review.documentId, filename: documentName }, [], { page }) } : null,
        other: planCheck ? () => setCheckingOther(true) : null,
        list: projectId ? roomCheck.open : null,
      }}
      layers={{ rooms: roomsLayer, roomsReady: Boolean(found), onRooms: setRoomsLayer }}
    />
  )

  const stepBack = () => {
    if (pointed?.kind === 'count' && pointed.picking) {
      setPointed({ ...pointed, picking: false })
      return true
    }
    if (pointed) {
      clear()
      return true
    }
    if (trace && !draft) {
      setTrace(null)
      return true
    }
    return false
  }

  const overlays = (
    <>
      {compareElement}
      {checkingOther && planCheck && <PlanCheckDialog open onOpenChange={setCheckingOther} projectId={planCheck.projectId} files={[planCheck.file]} />}
    </>
  )

  return {
    drawing,
    reading,
    dock,
    hint,
    pageLayer,
    card:
      docked && card ? (
        <div className="pointer-events-none absolute inset-x-3 bottom-[8.5rem] z-40 flex justify-center" data-testid="sheet-card-docked">
          {card}
        </div>
      ) : null,
    pointedPage: pointed?.page ?? null,
    roomsLayer,
    setRoomsLayer,
    stepBack,
    overlays,
  }
}

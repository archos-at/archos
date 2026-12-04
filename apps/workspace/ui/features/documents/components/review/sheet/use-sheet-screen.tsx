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
import { countName, sentenceCase } from '../../../lib/count-label'
import { decidedRun, fallsBackToRoom, keptRun } from '../../../lib/count-run'
import {
  boundsOf,
  boundsOfBoxes,
  centreOf,
  counted as countedOf,
  exampleCorners,
  hitsWithin,
  holds,
  roomAt,
  symbolAt,
  symbolCountOf,
  toCheck,
  traceClose,
  traceDrag,
  traceShape,
  type PageSize,
  type ShareBox,
  type Trace,
} from '../../../lib/sheet-pointing'
import { sheetReadingOf, type SheetReading, type SymbolTally } from '../../../lib/sheet-reading'
import { formatRounded } from '../../../lib/tape-format'
import { useRevisionCompare } from '../../revision-compare'
import { reviewToast } from '../review-toaster'
import { CountFindings } from '../measure/count-findings'
import { CountCard, type CountHow, type CountKinds, type CountPhase } from './count-card'
import { RoomCard, type PointedRoom } from './sheet-cards'
import { SheetDock, type SheetDockTool } from './sheet-dock'
import { SheetHint, useSheetHint } from './sheet-hint'
import { SheetPointer, type SheetPointerView } from './sheet-pointer'
import type { SpotFacts } from '../review-page-layer/sheet-menu'

const SNAP_RADIUS_PX = 12

interface CountPointed {
  kind: 'count'
  page: number
  at: PagePoint | null
  fallbackRoom: number | null
  example: PagePoint[]
  what: string | null
  how: CountHow
  asked: boolean
  asking: boolean
  scope: ShareBox | null
  picking: boolean
  removed: ReadonlySet<number>
  kept: ReadonlySet<number>
  saved: boolean
  savedAs: string | null
  run: number
  revision: number
  step: number | null
}

type Pointed = { kind: 'room'; page: number; index: number; at: PagePoint } | CountPointed

const PLACE_SLACK = 0.004

let runs = 0
const nextRun = (): number => (runs += 1)

const freshCount = (page: number, fields: Partial<CountPointed>): CountPointed => ({
  kind: 'count',
  page,
  at: null,
  fallbackRoom: null,
  example: [],
  what: null,
  how: 'words',
  asked: true,
  asking: false,
  scope: null,
  picking: false,
  removed: new Set(),
  kept: new Set(),
  saved: false,
  savedAs: null,
  run: nextRun(),
  revision: 0,
  step: null,
  ...fields,
})

export interface SheetScreen {
  drawing: boolean
  reading: SheetReading
  dock: (touch: boolean) => JSX.Element
  hint: (touch: boolean) => ReactNode
  pageLayer: (page: number) => JSX.Element | null
  spotAt: (page: number, at: PagePoint, size: PageSize) => SpotFacts
  card: ReactNode
  pointedPage: number | null
  counting: boolean
  roomsLayer: boolean
  setRoomsLayer: (on: boolean) => void
  stepBack: () => boolean
  startCount: () => void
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
  onShow,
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
  onShow?: (page: number, at: PagePoint) => void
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
  const [tallies, setTallies] = useState<Readonly<Record<number, Readonly<Record<string, SymbolTally>>>>>({})
  const [hovered, setHovered] = useState<number | null>(null)
  const { openRevisionCompare, compareElement } = useRevisionCompare()

  const { load } = tape
  const { detect, phase: roomsPhase, page: roomsPage } = rooms
  useEffect(() => {
    if (!open || !drawing) return
    load(page)
    if (roomsPhase !== 'detecting' && roomsPage !== page) detect(page)
  }, [open, drawing, page, load, detect, roomsPhase, roomsPage])

  const { readKinds } = tape
  const askingPage = pointed?.kind === 'count' && pointed.asking ? pointed.page : null
  const askingRun = pointed?.kind === 'count' && pointed.asking ? pointed.run : null
  useEffect(() => {
    if (askingPage !== null) readKinds(askingPage)
  }, [askingPage, askingRun, readKinds])

  const targets = tape.targetsOf(page)
  const found = rooms.page === page ? rooms.found : null
  const reading = useMemo(
    () =>
      sheetReadingOf({
        rooms: found,
        roomsPhase: rooms.page === page ? rooms.phase : 'detecting',
        targets,
        symbols: Object.values(tallies[page] ?? {}),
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

  const counted = pointed?.kind === 'count' && !pointed.asking && tape.mode === 'count' && tape.page === pointed.page ? tape : null
  const countAnswer = counted?.count ?? null
  const countView = useMemo(() => (countAnswer ? symbolCountOf(countAnswer) : null), [countAnswer])
  const countSettled = counted ? counted.phase !== 'measuring' && counted.phase !== 'placing' : false
  const hits = useMemo(() => (pointed?.kind === 'count' && countView ? hitsWithin(countView, pointed.scope, pointed.removed, pointed.kept) : []), [pointed, countView])
  const fallsBack = pointed?.kind === 'count' && fallsBackToRoom(pointed, countSettled, countView, hits)
  useEffect(() => {
    if (!fallsBack || pointed?.kind !== 'count' || pointed.fallbackRoom === null) return
    setPointed({ kind: 'room', page: pointed.page, index: pointed.fallbackRoom, at: pointed.at ?? [0.5, 0.5] })
    rooms.select(pointed.fallbackRoom)
  }, [fallsBack, pointed, rooms])

  const recount = useCallback(
    (next: CountPointed) => {
      setPointed({ ...next, asking: false, picking: false, removed: new Set(), kept: new Set(), saved: false, savedAs: null, run: nextRun(), revision: 0, step: null })
      setHovered(null)
      const area: PagePoint[] = next.scope ? exampleCorners(next.scope) : []
      if (next.what) return tape.countAt(next.page, area, next.what)
      if (!next.scope && next.example.length > 0) return tape.countAt(next.page, next.example)
      const point = next.at ?? (next.example.length === 2 ? centreOf(boundsOf(next.example)) : null)
      tape.countAt(next.page, point ? [...area, point] : area)
    },
    [tape]
  )

  const startCount = useCallback(() => {
    rooms.select(null)
    setTrace(null)
    if (draft) review.setDraft(null)
    tape.clear()
    setPointed((now) => freshCount(page, { asking: true, scope: now?.kind === 'count' && now.page === page ? now.scope : null }))
  }, [page, rooms, tape, draft, review])

  const clear = useCallback(() => {
    setPointed(null)
    rooms.select(null)
    if (tape.mode === 'count') tape.clear()
  }, [rooms, tape])

  const onClick = useCallback(
    (at: number, raw: PagePoint, size: PageSize) => {
      const closed = traceClose(trace, at, raw, size)
      if (closed) return measureTrace(closed)
      if (pointed?.kind === 'count' && pointed.page === at && !pointed.picking) {
        const place = toCheck(hits).find((hit) => holds(hit.box, raw, PLACE_SLACK))
        if (place) {
          setPointed({ ...pointed, step: place.index })
          return
        }
      }
      review.select(null)
      if (draft) review.setDraft(null)
      const roomHere = rooms.page === at ? roomAt(rooms.found, raw) : null
      const here = tape.targetsOf(at)
      const symbol = here ? symbolAt(here.segments, raw, size) : null
      const pointOnly = !symbol && (scan || (here !== null && here.segments.length === 0))
      if (symbol || pointOnly) {
        rooms.select(null)
        recount(freshCount(at, { at: raw, fallbackRoom: roomHere, example: symbol ? exampleCorners(symbol) : [raw], how: 'symbol', asked: false }))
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
    [trace, measureTrace, pointed, hits, review, draft, rooms, tape, scan, recount]
  )

  const pointerHandlers = useMemo(
    () => ({
      onClick,
      onDrag: (at: number, from: PagePoint, to: PagePoint, size: PageSize) =>
        measureTrace(traceDrag(trace, at, snap(at, from, size), snap(at, to, size), size)),
      onScope: (at: number, box: ShareBox) => {
        if (pointed?.kind !== 'count' || pointed.page !== at) return
        if (pointed.asking) return setPointed({ ...pointed, scope: box, picking: false })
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

  const spotAt = (at: number, raw: PagePoint, size: PageSize): SpotFacts => {
    if (!drawing) return { room: null, countAlike: null }
    const index = rooms.page === at ? roomAt(rooms.found, raw) : null
    const room = index === null ? null : roomOf(index)
    const here = tape.targetsOf(at)
    const symbol = here ? symbolAt(here.segments, raw, size) : null
    const keep = index !== null && room && rooms.canKeep && !keptRooms.has(`${at}:${index}`) ? () => void keepRoom(index, room.name) : null
    return {
      room: room ? { title: room.measurement ? `${room.name} · ${formatRounded(room.measurement, locale)}` : room.name, keep } : null,
      countAlike: symbol ? () => onClick(at, raw, size) : null,
    }
  }

  const askRoom = (at: number, index: number) => {
    const room = rooms.found?.rooms[index]
    if (!room) return
    const [x, y, w, h] = room.points.length > 0 ? boundsOf(room.points) : [room.labelAt[0] - 0.05, room.labelAt[1] - 0.05, 0.1, 0.1]
    setPointed(null)
    agent.compose(askRegionOf({ page: at, x, y, w, h }))
  }

  const name = pointed?.kind === 'count' ? countName({ kind: countView?.kind ?? null, lookedFor: countView?.lookedFor ?? null, asked: pointed.what }) : null
  const countLabel = pointed?.kind === 'count' ? (name ? sentenceCase(name, locale) : t('count.symbol')) : null
  const sure = countedOf(hits)
  const unsure = toCheck(hits)
  const places = pointed?.kind === 'count' && countView ? hitsWithin(countView, pointed.scope, new Set(), new Set()).filter((hit) => hit.place !== null).length : 0
  const current = pointed?.kind === 'count' ? (unsure.find((hit) => hit.index === pointed.step) ?? unsure[0] ?? null) : null
  const focusHit = hovered ?? current?.index ?? null
  const phase: CountPhase | null =
    pointed?.kind !== 'count'
      ? null
      : pointed.picking
        ? 'picking'
        : pointed.asking
          ? 'asking'
          : !counted || !countSettled || fallsBack
            ? 'counting'
            : !countView
              ? counted.phase === 'refused'
                ? 'refused'
                : 'failed'
              : countView.read === false && sure.length === 0 && unsure.length === 0
                ? 'unread'
                : 'counted'
  const heldKinds = pointed?.kind === 'count' ? tape.kindsOf(pointed.page) : null
  const pageKinds = heldKinds?.state === 'read' ? heldKinds.kinds : phase === 'counted' ? (countView?.kinds ?? []) : []
  const sameWords = (a: string | null | undefined, b: string) => a != null && a.trim().toLocaleLowerCase(locale) === b.trim().toLocaleLowerCase(locale)
  const countedKind = phase === 'counted' ? (pageKinds.find((each) => sameWords(countView?.kind, each.kind) || sameWords(name, each.kind))?.kind ?? null) : null
  const hintShown = useSheetHint(pointed?.kind === 'room' || (phase === 'counted' && hits.length > 1) || Boolean(trace && tape.reading))
  const hint = (touch: boolean): ReactNode =>
    drawing && hintShown && tool === 'select' && !pointed && !trace ? (
      <div className={cn('pointer-events-none absolute inset-x-3 z-30 flex justify-center', touch ? 'bottom-[8.75rem]' : 'bottom-16')}>
        <SheetHint touch={touch} />
      </div>
    ) : null
  const tallied = pointed?.kind === 'count' && phase === 'counted' && !pointed.scope && name ? { page: pointed.page, words: name } : null
  const talliedCount = sure.length
  const tallyPage = tallied?.page ?? null
  const tallyWords = tallied?.words ?? null
  useEffect(() => {
    if (tallyPage === null || tallyWords === null) return
    const key = tallyWords.toLowerCase()
    setTallies((now) =>
      now[tallyPage]?.[key]?.count === talliedCount
        ? now
        : { ...now, [tallyPage]: { ...now[tallyPage], [key]: { words: tallyWords, count: talliedCount } } }
    )
  }, [tallyPage, tallyWords, talliedCount])

  const show = (index: number) => {
    const hit = hits.find((each) => each.index === index)
    if (hit && pointed) onShow?.(pointed.page, centreOf(hit.box))
  }
  const decide = (index: number, yes: boolean) => {
    if (pointed?.kind !== 'count') return
    const after = unsure.filter((hit) => hit.index !== index)
    const next = after.find((hit) => hit.index > index) ?? after[0] ?? null
    setPointed({
      ...decidedRun(pointed),
      kept: yes ? new Set(pointed.kept).add(index) : pointed.kept,
      removed: yes ? pointed.removed : new Set(pointed.removed).add(index),
      step: next?.index ?? null,
    })
    setHovered(null)
    if (next) show(next.index)
  }

  const keepingCount = useRef(false)
  const keepCount = async () => {
    if (pointed?.kind !== 'count' || !review.create || keepingCount.current) return
    const box = boundsOfBoxes(sure.map((hit) => hit.box))
    if (!box) return
    const [x, y, w, h] = box
    const { run, revision, savedAs } = pointed
    keepingCount.current = true
    const created = await review
      .create({ kind: 'hint', body: t('count.keptBody', { label: countLabel ?? t('count.symbol'), count: sure.length }) }, { page: pointed.page, shape: 'region', x, y, w, h, points: null })
      .finally(() => {
        keepingCount.current = false
      })
    if (!created) return
    if (savedAs) void review.remove(savedAs)
    setPointed((now) => (now?.kind === 'count' ? keptRun(now, { run, revision }, created.id) : now))
    toast(t('count.kept'), reviewToast())
  }

  const roomCard: ReactNode = (() => {
    if (pointed?.kind !== 'room') return null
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
  })()

  const countCard: ReactNode =
    pointed?.kind === 'count' && phase ? (
      <CountCard
        phase={phase}
        compact={docked}
        label={countLabel ?? t('count.symbol')}
        how={pointed.how}
        hits={hits}
        places={places}
        scope={pointed.scope ? 'area' : 'sheet'}
        scan={scan}
        partial={countView?.read === false && phase === 'counted'}
        notes={countView ? { exampleInLegend: countView.exampleInLegend, notLookedAt: countView.notLookedAt, leftOut: countView.leftOut } : undefined}
        kept={pointed.saved}
        current={current?.index ?? null}
        kinds={
          {
            reading: phase === 'asking' && heldKinds?.state === 'reading',
            shown: pageKinds.map((each) => ({ kind: each.kind, found: each.found, label: sentenceCase(each.kind, locale) })),
            current: countedKind,
            onPick: (kind) => recount({ ...pointed, what: kind, how: 'words', asked: true, at: null, example: [], fallbackRoom: null }),
          } satisfies CountKinds
        }
        findings={
          review.canAnnotate ? (
            <CountFindings key={`${pointed.page}:${sure.length}:${countLabel}`} boxes={sure.map((hit) => hit.box)} page={pointed.page} name={countLabel ?? ''} onCreate={review.createBatch} />
          ) : null
        }
        onStep={(index) => {
          setPointed({ ...pointed, step: index })
          show(index)
        }}
        onFocusHit={setHovered}
        onDecide={decide}
        onScope={(scope) => {
          if (scope === 'cancel') return setPointed({ ...pointed, picking: false })
          if (scope === 'picking') return setPointed({ ...pointed, picking: true })
          recount({ ...pointed, scope: null })
        }}
        onAsk={(words) => recount({ ...pointed, what: words, how: 'words', asked: true, at: null, example: [], fallbackRoom: null })}
        onAnother={startCount}
        onRetry={() => recount(pointed)}
        onKeep={review.canAnnotate ? () => void keepCount() : null}
        onClose={clear}
      />
    ) : null

  const countSide = (() => {
    const shown = sure.concat(unsure)
    if (shown.length === 0) return 'right'
    const mean = shown.reduce((sum, hit) => sum + centreOf(hit.box)[0], 0) / shown.length
    return mean > 0.55 ? 'left' : 'right'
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
      focusHit: pointed?.kind === 'count' && pointed.page === at ? focusHit : null,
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
        card={!docked && pointed?.kind === 'room' && pointed.page === at ? { at: pointed.at, node: roomCard } : null}
      />
    )
  }

  const older = review.revision?.replaces[0] ?? null
  const dockTool: SheetDockTool | null = tool === 'select' ? 'select' : tool === 'point' ? 'comment' : tool === 'ask' ? 'ask' : null
  const dock = (touch: boolean) => (
    <SheetDock
      touch={touch}
      tool={pointed?.kind === 'count' && dockTool === 'select' ? 'count' : dockTool}
      onTool={(next) => {
        if (next === 'count') {
          if (tool !== 'select') setTool('select')
          return pointed?.kind === 'count' ? clear() : startCount()
        }
        clear()
        setTool(next === 'comment' ? (tool === 'point' ? 'select' : 'point') : next === 'ask' ? (tool === 'ask' ? 'select' : 'ask') : 'select')
      }}
      canComment={review.writable}
      commentOnlyCurrent={!review.revisions.isCurrent}
      canAsk={agent.available && review.writable}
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
    spotAt,
    card: countCard ? (
      <div
        className={cn(
          'pointer-events-none absolute z-40 flex flex-col',
          docked ? 'inset-x-3 top-[40%] bottom-[8.5rem] items-center justify-end' : cn('top-3 bottom-20', countSide === 'left' ? 'left-3 items-start' : 'right-3 items-end')
        )}
        data-testid={docked ? 'sheet-card-docked' : 'sheet-count-panel'}
        data-side={docked ? undefined : countSide}
      >
        {countCard}
      </div>
    ) : docked && roomCard ? (
      <div className="pointer-events-none absolute inset-x-3 bottom-[8.5rem] z-40 flex justify-center" data-testid="sheet-card-docked">
        {roomCard}
      </div>
    ) : null,
    pointedPage: pointed?.page ?? null,
    counting: pointed?.kind === 'count',
    roomsLayer,
    setRoomsLayer,
    stepBack,
    startCount,
    overlays,
  }
}

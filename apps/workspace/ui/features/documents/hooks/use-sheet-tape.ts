'use client'

// The tape on a PDF drawing: points snap in the browser from the page's snap targets, a live value is provisional,
// and only the engine's measurement (asked when the shape is finished) becomes the reading shown at the line.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MeasureShape, PagePoint } from '@/lib/annotations/measure-shapes'
import { RequestError } from '@/lib/api/json-client'
import { measureOnSheet } from '@/lib/drawing-tape/client'
import type {
  MeasureRequest,
  MeasureResponse,
  TapeCount,
  TapeMeasurement,
  TapeNoNumber,
} from '@/lib/drawing-tape/wire'
import { fetchSnapTargets, type SnapScale, type SnapTargets } from '@/lib/drawing-tape/snap-wire'
import {
  buildSnapIndex,
  provisionalArea,
  provisionalLength,
  scaleOf as scaleUnder,
  snapPoint,
  type SnapIndex,
  type SnapKind,
} from '../lib/sheet-snap'

export const TAPE_MODES = ['drawn', 'room', 'count'] as const
export type TapeMode = (typeof TAPE_MODES)[number]
export const STRIP_MODES = ['drawn', 'room'] as const
export type StripMode = (typeof STRIP_MODES)[number]
type Operation = MeasureRequest['operation']
const FEWEST: Record<TapeMode, number> = { drawn: 2, room: 1, count: 2 }
const AT_ONCE: Record<TapeMode, number | null> = { drawn: null, room: 1, count: 2 }
const OPERATION_OF_SHAPE: Record<MeasureShape, Operation> = { line: 'distance', path: 'path', polygon: 'area' }
export const closesShape = (mode: TapeMode, placed: number): boolean =>
  mode === 'room' || (mode === 'drawn' && placed >= 3)
const operationOf = (mode: TapeMode, placed: number, closed = false): Operation =>
  mode === 'drawn' ? (closed ? 'area' : placed > 2 ? 'path' : 'distance') : mode
const sheetScale = (targets: SnapTargets): SnapScale[] => [
  {
    region: null,
    state: 'verified',
    source: 'none',
    metresPerShare: [targets.widthMm / 1000, targets.heightMm / 1000],
    ratio: 1,
  },
]
const placesFree = (mode: TapeMode): boolean => mode === 'room' || mode === 'count'
const inDoubt = (reading: TapeMeasurement): boolean =>
  reading.provenance !== 'printed_figure' && reading.scaleState !== 'verified'
const SNAP_RADIUS_PX = 12
export const TARGETS_RETRY_MS = 15_000
type SheetPages = ReadonlyMap<number, { targets: SnapTargets; index: SnapIndex }>
const NO_PAGES: SheetPages = new Map()
const CLOSE_RADIUS_PX = 10

export type TapePhase = 'placing' | 'measuring' | 'measured' | 'refused' | 'failed'
export interface TapeHover {
  page: number
  at: PagePoint
  kind: SnapKind
  closing?: boolean
}
export interface PageSize {
  width: number
  height: number
}
export interface TapeShape {
  page: number
  shape: MeasureShape
  points: PagePoint[]
}
export type TapeMeasure = (documentId: string, body: MeasureRequest) => Promise<MeasureResponse>
export type PageKind = TapeCount['kinds'][number]
export type PageKinds = { state: 'reading' } | { state: 'read'; kinds: readonly PageKind[] } | { state: 'failed' }
export type TapeTargets = (documentId: string, page: number) => Promise<SnapTargets>

export interface SheetTape {
  available: boolean
  active: boolean
  mode: TapeMode
  setMode: (mode: TapeMode) => void
  page: number | null
  points: PagePoint[]
  kinds: SnapKind[]
  hover: TapeHover | null
  phase: TapePhase
  reading: TapeMeasurement | null
  refusal: TapeNoNumber | null
  count: TapeCount | null
  provisional: { value: number; unit: 'm' | 'm2' } | null
  onSheet: boolean
  legs: number[] | null
  doubtful: boolean
  closed: boolean
  canFinish: boolean
  canClose: boolean
  scaleOf: (page: number) => SnapTargets['scales'] | null
  targetsOf: (page: number) => SnapTargets | null
  unscaled: (page: number) => boolean
  refresh: () => void
  again: (kept: TapeShape) => void
  countAt: (page: number, points: PagePoint[], what?: string) => void
  kindsOf: (page: number) => PageKinds | null
  readKinds: (page: number) => void
  load: (page: number) => void
  snap: (page: number, raw: PagePoint, size: PageSize, free?: boolean) => { at: PagePoint; kind: SnapKind }
  pointer: (page: number, raw: PagePoint | null, size: PageSize, free?: boolean) => void
  add: (page: number, raw: PagePoint, size: PageSize, free?: boolean) => void
  stretch: (page: number, from: PagePoint, to: PagePoint, size: PageSize, free: boolean, done: boolean) => void
  undo: () => void
  finish: () => void
  close: () => void
  clear: () => void
}

const EMPTY = { page: null as number | null, points: [] as PagePoint[], kinds: [] as SnapKind[], closed: false }
const NO_ANSWER = { reading: null, refusal: null, count: null } as const

export const IDLE_TAPE: SheetTape = {
  available: false,
  active: false,
  mode: 'drawn',
  setMode: () => undefined,
  page: null,
  points: [],
  kinds: [],
  hover: null,
  phase: 'placing',
  reading: null,
  refusal: null,
  count: null,
  provisional: null,
  onSheet: false,
  legs: null,
  doubtful: false,
  closed: false,
  canFinish: false,
  canClose: false,
  scaleOf: () => null,
  targetsOf: () => null,
  unscaled: () => false,
  refresh: () => {},
  again: () => undefined,
  countAt: () => undefined,
  kindsOf: () => null,
  readKinds: () => undefined,
  load: () => undefined,
  snap: (_page, raw) => ({ at: raw, kind: 'free' }),
  pointer: () => undefined,
  add: () => undefined,
  stretch: () => undefined,
  undo: () => undefined,
  finish: () => undefined,
  close: () => undefined,
  clear: () => undefined,
}

const near = (a: PagePoint, b: PagePoint, size: PageSize, px: number) =>
  Math.hypot((a[0] - b[0]) * size.width, (a[1] - b[1]) * size.height) <= px

export function useSheetTape({
  documentId,
  available,
  active,
  measure = measureOnSheet,
  targets = fetchSnapTargets,
}: {
  documentId: string
  available: boolean
  active: boolean
  measure?: TapeMeasure
  targets?: TapeTargets
}): SheetTape {
  const [mode, setModeState] = useState<TapeMode>('drawn')
  const [shape, setShape] = useState(EMPTY)
  const [hover, setHover] = useState<TapeHover | null>(null)
  const [phase, setPhase] = useState<TapePhase>('placing')
  const [answer, setAnswer] = useState<{
    reading: TapeMeasurement | null
    refusal: TapeNoNumber | null
    count: TapeCount | null
  }>(NO_ANSWER)
  const [held, setHeld] = useState<{ documentId: string; pages: SheetPages }>({ documentId, pages: NO_PAGES })
  const loaded = held.documentId === documentId ? held.pages : NO_PAGES
  // Replaced with every sheet and every refresh, so that an answer to an earlier one is dropped.
  const asked = useRef({ documentId, pages: new Set<number>() })
  const ticket = useRef(0)
  const [pageKinds, setPageKinds] = useState<ReadonlyMap<string, PageKinds>>(new Map())
  const kindsHeld = useRef<ReadonlyMap<string, PageKinds>>(new Map())
  const kindsKeys = useRef<(page: number) => string | null>(() => null)
  const offered = available

  const clear = useCallback(() => {
    ticket.current += 1
    setShape(EMPTY)
    setHover(null)
    setPhase('placing')
    setAnswer(NO_ANSWER)
  }, [])

  useEffect(() => {
    kindsHeld.current = new Map()
    setPageKinds(kindsHeld.current)
    clear()
  }, [documentId, clear])

  const kindsKey = useCallback(
    (page: number): string | null => {
      const here = loaded.get(page)
      return here ? `${documentId}:${here.targets.versionId ?? ''}:${page}` : null
    },
    [documentId, loaded]
  )
  useEffect(() => {
    kindsKeys.current = kindsKey
  }, [kindsKey])
  const holdKinds = useCallback((key: string, kinds: PageKinds) => {
    kindsHeld.current = new Map(kindsHeld.current).set(key, kinds)
    setPageKinds(kindsHeld.current)
  }, [])
  useEffect(() => {
    if (!active) clear()
  }, [active, clear])

  const load = useCallback(
    (page: number) => {
      if (asked.current.documentId !== documentId) asked.current = { documentId, pages: new Set() }
      const asks = asked.current
      if (asks.pages.has(page)) return
      asks.pages.add(page)
      targets(documentId, page)
        .then((found) => {
          if (asked.current !== asks) return
          setHeld((was) => ({
            documentId,
            pages: new Map(was.documentId === documentId ? was.pages : NO_PAGES).set(page, {
              targets: found,
              index: buildSnapIndex(found),
            }),
          }))
        })
        .catch(() => setTimeout(() => asks.pages.delete(page), TARGETS_RETRY_MS))
    },
    [documentId, targets]
  )

  const refresh = useCallback(() => {
    if (asked.current.documentId !== documentId) return
    const pages = [...asked.current.pages]
    asked.current = { documentId, pages: new Set() }
    pages.forEach(load)
  }, [documentId, load])

  const snap = useCallback(
    (
      page: number,
      raw: PagePoint,
      size: PageSize,
      free = false
    ): { at: PagePoint; kind: SnapKind } => {
      if (free) return { at: raw, kind: 'free' }
      const here = loaded.get(page)
      if (!here) {
        load(page)
        return { at: raw, kind: 'free' }
      }
      return snapPoint(here.index, raw, size, SNAP_RADIUS_PX) ?? { at: raw, kind: 'free' }
    },
    [loaded, load]
  )

  const settled = phase !== 'placing'
  const pointer = useCallback(
    (page: number, raw: PagePoint | null, size: PageSize, free = false) => {
      if (!active || !raw || settled) {
        setHover(null)
        if (raw) load(page)
        return
      }
      const found = snap(page, raw, size, free || placesFree(mode))
      const [first] = shape.page === page ? shape.points : []
      if (first && closesShape(mode, shape.points.length) && near(found.at, first, size, CLOSE_RADIUS_PX)) {
        setHover({ page, at: first, kind: 'vertex', closing: true })
        return
      }
      setHover({ page, at: found.at, kind: found.kind })
    },
    [active, settled, snap, load, mode, shape]
  )

  const sheetOnly = useCallback((page: number) => loaded.get(page)?.targets.scales.length === 0, [loaded])

  const run = useCallback(
    async (page: number, points: PagePoint[], operation: Operation, what?: string) => {
      const mine = ++ticket.current
      setHover(null)
      if (operation !== 'count' && operation !== 'room' && sheetOnly(page)) {
        setAnswer(NO_ANSWER)
        setPhase('measured')
        return
      }
      setPhase('measuring')
      try {
        const result = await measure(documentId, { page, operation, points, ...(what ? { what } : {}) })
        if (ticket.current !== mine) return
        if ('measurement' in result && operation !== 'count') {
          setAnswer({ ...NO_ANSWER, reading: result.measurement })
          setPhase('measured')
          if (operation === 'room') {
            const outline = result.measurement.points
            setShape({ page, points: outline, kinds: outline.map((): SnapKind => 'free'), closed: true })
          }
        } else if ('count' in result) {
          const key = kindsKeys.current(page)
          if (key && result.count.kinds.length > 0) holdKinds(key, { state: 'read', kinds: result.count.kinds })
          setAnswer({ ...NO_ANSWER, count: result.count })
          setPhase('measured')
        } else if ('noNumber' in result) {
          setAnswer({ ...NO_ANSWER, refusal: result.noNumber })
          setPhase('refused')
        } else setPhase('failed')
      } catch (error) {
        if (ticket.current !== mine) return
        setAnswer(NO_ANSWER)
        setPhase(error instanceof RequestError && error.status === 422 ? 'refused' : 'failed')
      }
    },
    [documentId, measure, holdKinds, sheetOnly]
  )

  const add = useCallback(
    (page: number, raw: PagePoint, size: PageSize, free = false) => {
      if (!active || phase === 'measuring' || (mode === 'room' && sheetOnly(page))) return
      const before = settled || shape.page !== page ? EMPTY : shape
      const found = snap(page, raw, size, free || placesFree(mode))
      const [first] = before.points
      if (
        closesShape(mode, before.points.length) &&
        first &&
        near(found.at, first, size, CLOSE_RADIUS_PX)
      ) {
        setShape({ ...before, closed: true })
        void run(page, before.points, operationOf(mode, before.points.length, true))
        return
      }
      const last = before.points[before.points.length - 1]
      if (last && near(found.at, last, size, 3)) return
      const points = [...before.points, found.at]
      setShape({ page, points, kinds: [...before.kinds, found.kind], closed: false })
      setHover({ page, at: found.at, kind: found.kind })
      setPhase('placing')
      setAnswer(NO_ANSWER)
      if (AT_ONCE[mode] === points.length) void run(page, points, operationOf(mode, points.length))
    },
    [active, phase, settled, shape, snap, mode, run, sheetOnly]
  )

  const stretch = useCallback(
    (page: number, from: PagePoint, to: PagePoint, size: PageSize, free: boolean, done: boolean) => {
      if (!active || mode !== 'drawn' || phase === 'measuring') return
      const a = snap(page, from, size, free).at
      const b = snap(page, to, size, free).at
      const corners: PagePoint[] = [a, [b[0], a[1]], b, [a[0], b[1]]]
      const flat = Math.abs(b[0] - a[0]) * size.width < 3 || Math.abs(b[1] - a[1]) * size.height < 3
      setHover(null)
      setAnswer(NO_ANSWER)
      if (done && flat) {
        setShape(EMPTY)
        setPhase('placing')
        return
      }
      setShape({ page, points: corners, kinds: corners.map((): SnapKind => 'free'), closed: true })
      setPhase('placing')
      if (done) void run(page, corners, 'area')
    },
    [active, mode, phase, snap, run]
  )

  const canFinish =
    active &&
    phase === 'placing' &&
    !shape.closed &&
    AT_ONCE[mode] === null &&
    shape.page !== null &&
    shape.points.length >= FEWEST[mode]
  const finish = useCallback(() => {
    if (canFinish && shape.page !== null) void run(shape.page, shape.points, operationOf(mode, shape.points.length))
  }, [canFinish, shape, mode, run])
  const canClose = canFinish && mode === 'drawn' && closesShape(mode, shape.points.length)
  const close = useCallback(() => {
    if (!canClose || shape.page === null) return
    setShape({ ...shape, closed: true })
    void run(shape.page, shape.points, 'area')
  }, [canClose, shape, run])

  const undo = useCallback(() => {
    if (settled) {
      clear()
      return
    }
    setShape((current) =>
      current.points.length <= 1
        ? EMPTY
        : { ...current, points: current.points.slice(0, -1), kinds: current.kinds.slice(0, -1), closed: false }
    )
  }, [settled, clear])

  const setMode = useCallback(
    (next: TapeMode) => {
      clear()
      setModeState(next)
    },
    [clear]
  )

  const scaleOf = useCallback((page: number) => loaded.get(page)?.targets.scales ?? null, [loaded])
  const targetsOf = useCallback((page: number) => loaded.get(page)?.targets ?? null, [loaded])
  const countAt = useCallback(
    (page: number, points: PagePoint[], what?: string) => {
      setModeState('count')
      setShape({ page, points, kinds: points.map((): SnapKind => 'free'), closed: false })
      void run(page, points, 'count', what)
    },
    [run]
  )
  const kindsOf = useCallback((page: number) => {
    const key = kindsKey(page)
    return key ? (pageKinds.get(key) ?? null) : null
  }, [kindsKey, pageKinds])
  const readKinds = useCallback(
    (page: number) => {
      const key = kindsKey(page)
      const held = key ? kindsHeld.current.get(key) : null
      if (!key || (held && held.state !== 'failed')) return
      holdKinds(key, { state: 'reading' })
      const settle = (kinds: readonly PageKind[] | null) => {
        if (kindsHeld.current.get(key)?.state !== 'reading') return
        holdKinds(key, kinds ? { state: 'read', kinds } : { state: 'failed' })
      }
      measure(documentId, { page, operation: 'count', points: [] })
        .then((result) => settle('count' in result ? result.count.kinds : null))
        .catch(() => settle(null))
    },
    [kindsKey, holdKinds, measure, documentId]
  )
  const unscaled = sheetOnly
  const again = useCallback(
    ({ page, shape: kept, points }: TapeShape) => {
      setModeState('drawn')
      setShape({ page, points, kinds: points.map((): SnapKind => 'free'), closed: kept === 'polygon' })
      void run(page, points, OPERATION_OF_SHAPE[kept])
    },
    [run]
  )
  const live = useMemo(() => {
    if (shape.page === null || placesFree(mode)) return null
    const targets = loaded.get(shape.page)?.targets
    if (!targets) return null
    const onSheet = targets.scales.length === 0
    const drawing = phase === 'placing' || phase === 'measuring' || (onSheet && phase === 'measured')
    if (!drawing) return null
    const scales = onSheet ? sheetScale(targets) : targets.scales
    const placed = shape.points
    const resting = phase === 'placing' && hover?.page === shape.page ? hover : null
    const closed = shape.closed || Boolean(resting?.closing)
    const guided = resting && !closed ? [...placed, resting.at] : placed
    const value = closed ? provisionalArea(placed, scales) : guided.length >= 2 ? provisionalLength(guided, scales) : null
    if (value === null) return null
    const ends = shape.closed ? [...placed, placed[0]] : placed
    const legs = ends.slice(1).map((end, i) => provisionalLength([ends[i], end], scales))
    return {
      provisional: { value, unit: closed ? ('m2' as const) : ('m' as const) },
      legs: legs.length >= 2 && legs.every((leg) => leg !== null) ? (legs as number[]) : null,
      onSheet,
      doubtful: !onSheet && scaleUnder(closed ? placed : guided, scales, closed)?.state !== 'verified',
    }
  }, [shape, phase, loaded, hover, mode])
  const doubtful = answer.reading ? inDoubt(answer.reading) : (live?.doubtful ?? false)
  const closed = mode === 'room' || shape.closed

  return useMemo(
    () => ({
      available: offered,
      active: active && offered,
      mode,
      setMode,
      page: shape.page,
      points: shape.points,
      kinds: shape.kinds,
      hover,
      phase,
      reading: answer.reading,
      refusal: answer.refusal,
      count: answer.count,
      provisional: live?.provisional ?? null,
      onSheet: live?.onSheet ?? (shape.page !== null && sheetOnly(shape.page)),
      legs: live?.legs ?? null,
      doubtful,
      closed,
      canFinish,
      canClose,
      scaleOf,
      targetsOf,
      unscaled,
      refresh,
      again,
      countAt,
      kindsOf,
      readKinds,
      load,
      snap,
      pointer,
      add,
      stretch,
      undo,
      finish,
      close,
      clear,
    }),
    [
      offered,
      active,
      mode,
      setMode,
      shape,
      hover,
      phase,
      answer,
      live,
      doubtful,
      closed,
      canFinish,
      canClose,
      scaleOf,
      targetsOf,
      unscaled,
      refresh,
      again,
      countAt,
      kindsOf,
      readKinds,
      load,
      snap,
      pointer,
      add,
      stretch,
      undo,
      finish,
      close,
      clear,
      sheetOnly,
    ]
  )
}

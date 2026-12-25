'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as Press } from 'react'
import { Minus, Plus, Rotate3d } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { ShapeElement, ShapeHeader, ShapePart } from '@/lib/bim/model-shape-wire'
import { cn } from '@/lib/utils'
import { EnlargeButton } from '../host/enlarge-button'
import { Notice, type HostApp, type ViewProps } from '../host/host-app'
import { buildingIn, type Building, type Cut, type Look } from './building'
import { inkOf, readInks, type Inks } from './building-inks'
import { FIRST_LOOK, INTO_A_FLOOR, framing, nearer, onTheWay, shifted, turned, type Box, type Camera } from './camera'
import type { NamedElement } from './model-of-result'
import { buildingParts } from './shape-parts'

const CUT_ABOVE_FLOOR = 1.4
const SLAB = 0.45
const FLIGHT_MS = 550
const A_PRESS = 5
const LEAST_ROUND_AN_ELEMENT = 3

/** Where a floor is cut: through its walls, below the next floor when the floors stand close. */
export function cutOf(storeys: ShapeHeader['storeys'], name: string | null): Cut {
  const index = storeys.findIndex((storey) => storey.name === name)
  const floor = storeys[index]?.floor
  if (floor === undefined) return null
  const next = storeys.slice(index + 1).find((storey) => storey.floor > floor + 0.5)?.floor
  return { from: floor - SLAB, to: Math.min(floor + CUT_ABOVE_FLOOR, next === undefined ? Infinity : next - SLAB) }
}

const grown = (box: Box, by: number): Box => {
  const widen = (low: number, high: number): [number, number] => {
    const air = Math.max(0, (by - (high - low)) / 2)
    return [low - air, high + air]
  }
  const [x0, x1] = widen(box[0], box[3])
  const [y0, y1] = widen(box[1], box[4])
  const [z0, z1] = widen(box[2], box[5])
  return [x0, y0, z0, x1, y1, z1]
}

interface StageProps {
  app: HostApp
  modelId: string
  file: string
  hostContext: ViewProps['hostContext']
  marked: ReadonlyMap<string, NamedElement>
  picked: string | null
  storey: string | null
  onStorey: (name: string | null) => void
  onPick: (element: ShapeElement | null) => void
  onUndrawn: () => void
}

export function BuildingStage({ app, modelId, file, hostContext, marked, picked, storey, onStorey, onPick, onUndrawn }: StageProps) {
  const t = useTranslations(mcpAppsCopy)
  const dark = hostContext?.theme === 'dark'
  const fullscreen = hostContext?.displayMode === 'fullscreen'
  const canvas = useRef<HTMLCanvasElement>(null)
  const building = useRef<Building | null>(null)
  const camera = useRef<Camera | null>(null)
  const flight = useRef(0)
  const [parts, setParts] = useState<ShapePart[]>([])
  const [cutShort, setCutShort] = useState(false)
  const first = parts[0]
  const storeys = useMemo(() => first?.storeys ?? [], [first])
  const cut = useMemo(() => cutOf(storeys, storey), [storeys, storey])
  const inks = useMemo<Inks>(() => readInks(dark), [dark])

  const look = useCallback((): Look | null => (camera.current ? { camera: camera.current, cut, line: inks.line } : null), [cut, inks])
  const draw = useCallback(() => {
    const at = look()
    if (at) building.current?.draw(at)
  }, [look])
  const latestDraw = useRef(draw)
  useEffect(() => {
    latestDraw.current = draw
  }, [draw])

  const flyTo = useCallback((to: Camera) => {
    cancelAnimationFrame(flight.current)
    const from = camera.current
    if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      camera.current = to
      latestDraw.current()
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const share = (now - start) / FLIGHT_MS
      camera.current = onTheWay(from, to, share)
      latestDraw.current()
      if (share < 1) flight.current = requestAnimationFrame(step)
    }
    flight.current = requestAnimationFrame(step)
  }, [])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let made: Building | null = null
    try {
      made = buildingIn(element)
    } catch (error) {
      console.error('[mcp-app] the building cannot be drawn', error)
    }
    if (!made) {
      onUndrawn()
      return
    }
    building.current = made
    let current = true
    let read = 0
    void (async () => {
      try {
        for await (const part of buildingParts(app, modelId)) {
          if (!current) return
          made.add(part)
          read += 1
          setParts((held) => [...held, part])
        }
      } catch (error) {
        console.error('[mcp-app] the building could not be read', error)
        if (!current) return
        if (read === 0) onUndrawn()
        else setCutShort(true)
      }
    })()
    return () => {
      current = false
      cancelAnimationFrame(flight.current)
      building.current = null
      setParts([])
      setCutShort(false)
    }
  }, [app, modelId, onUndrawn])

  useEffect(() => {
    if (parts.length === 0) return
    building.current?.paint((element) => inkOf(element, inks, { marked, picked, cut: cut !== null }))
    draw()
  }, [parts, inks, marked, picked, cut, draw])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const fit = () => {
      const density = Math.min(window.devicePixelRatio || 1, 2)
      element.width = Math.round(element.clientWidth * density)
      element.height = Math.round(element.clientHeight * density)
      latestDraw.current()
    }
    fit()
    const sizes = new ResizeObserver(fit)
    sizes.observe(element)
    return () => sizes.disconnect()
  }, [])

  const boxes = useMemo(() => new Map(parts.flatMap((part) => part.elements.flatMap((one) => (one.globalId ? [[one.globalId, one.box] as const] : [])))), [parts])
  const pickedBox = picked === null ? undefined : boxes.get(picked)
  useEffect(() => {
    const element = canvas.current
    if (!first || !element) return
    const aspect = element.clientWidth / Math.max(1, element.clientHeight)
    if (pickedBox) {
      const from = camera.current ?? FIRST_LOOK
      flyTo(framing(grown(pickedBox, LEAST_ROUND_AN_ELEMENT), aspect, { around: from.around, above: Math.max(from.above, 0.6) }, 1.9))
      return
    }
    const [x0, y0, z0, x1, y1, z1] = first.whole
    flyTo(cut ? framing([x0, Math.max(y0, cut.from), z0, x1, Math.min(y1, cut.to), z1], aspect, INTO_A_FLOOR) : framing([x0, y0, z0, x1, y1, z1], aspect, FIRST_LOOK))
  }, [first, cut, pickedBox, flyTo, fullscreen])

  const move = useCallback(
    (change: (held: Camera) => Camera) => {
      cancelAnimationFrame(flight.current)
      if (!camera.current) return
      camera.current = change(camera.current)
      latestDraw.current()
    },
    [],
  )
  const reach = first ? Math.hypot(first.whole[3] - first.whole[0], first.whole[5] - first.whole[2]) : 1
  const closer = (factor: number) => move((held) => nearer(held, factor, reach))

  const presses = useRef(new Map<number, { x: number; y: number }>())
  const travelled = useRef(0)
  const onPointerDown = (event: Press<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    if (presses.current.size === 0) travelled.current = 0
    presses.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
  }
  const onPointerMove = (event: Press<HTMLCanvasElement>) => {
    const held = presses.current.get(event.pointerId)
    if (!held) return
    const dx = event.clientX - held.x
    const dy = event.clientY - held.y
    const other = [...presses.current].find(([id]) => id !== event.pointerId)?.[1]
    presses.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    travelled.current += Math.hypot(dx, dy)
    if (other) {
      const before = Math.hypot(held.x - other.x, held.y - other.y)
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y)
      move((at) => shifted(nearer(at, after / Math.max(1, before), reach), dx / 2, dy / 2, event.currentTarget.clientHeight))
    } else if (event.shiftKey || (event.buttons & 6) !== 0) {
      move((at) => shifted(at, dx, dy, event.currentTarget.clientHeight))
    } else move((at) => turned(at, dx, dy))
  }
  const onPointerUp = (event: Press<HTMLCanvasElement>) => {
    const pressed = presses.current.delete(event.pointerId) && presses.current.size === 0 && travelled.current < A_PRESS
    const at = look()
    if (!pressed || !at) return
    const frame = event.currentTarget.getBoundingClientRect()
    onPick(building.current?.at(event.clientX - frame.left, event.clientY - frame.top, at) ?? null)
  }

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    // In the chat the wheel scrolls the conversation, unless a key says it is meant for the building.
    const onWheel = (event: WheelEvent) => {
      if (!fullscreen && !event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      move((held) => nearer(held, Math.exp(-event.deltaY * 0.0015), reach))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [fullscreen, move, reach])

  const leftOut = first?.leftOut ?? 0
  return (
    <div className="bg-desk rounded-surface relative min-w-0 overflow-hidden self-start">
      <canvas
        ref={canvas}
        role="img"
        aria-label={t('modelView.drawing', { name: file })}
        data-testid="model-stage"
        data-parts={parts.length}
        className={cn('block w-full cursor-grab active:cursor-grabbing', fullscreen ? 'h-[80dvh] touch-none' : 'h-[26rem] touch-pan-y max-sm:h-80')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(event) => presses.current.delete(event.pointerId)}
        onContextMenu={(event) => event.preventDefault()}
      />
      {!first && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Notice testId="model-stage-loading">{t('modelView.building')}</Notice>
        </div>
      )}
      {storeys.length > 1 && <Storeys storeys={storeys} marked={marked} shown={storey} onShow={onStorey} />}
      <div className="absolute right-2 bottom-2 flex items-center">
        <Button variant="ghost" size="icon" data-testid="model-further" aria-label={t('sheet.zoomOut')} onClick={() => closer(1 / 1.35)}>
          <Minus aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" data-testid="model-nearer" aria-label={t('sheet.zoomIn')} onClick={() => closer(1.35)}>
          <Plus aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          data-testid="model-whole"
          aria-label={t('modelView.whole')}
          onClick={() => {
            onPick(null)
            onStorey(null)
            const element = canvas.current
            if (first && element) flyTo(framing(first.whole, element.clientWidth / Math.max(1, element.clientHeight), FIRST_LOOK))
          }}
        >
          <Rotate3d aria-hidden />
        </Button>
        <EnlargeButton app={app} hostContext={hostContext} />
      </div>
      {(cutShort || leftOut > 0) && (
        <div className="absolute bottom-4 left-3 flex max-w-[55%] flex-col gap-0.5 text-xs">
          {cutShort && (
            <p role="status" className="text-warning font-medium text-pretty" data-testid="model-cut-short">
              {t('modelView.cutShort')}
            </p>
          )}
          {leftOut > 0 && <p className="text-muted-foreground">{t('modelView.leftOut', { count: leftOut })}</p>}
        </div>
      )}
    </div>
  )
}

interface StoreysProps {
  storeys: ShapeHeader['storeys']
  marked: ReadonlyMap<string, NamedElement>
  shown: string | null
  onShow: (name: string | null) => void
}

function Storeys({ storeys, marked, shown, onShow }: StoreysProps) {
  const t = useTranslations(mcpAppsCopy)
  const counts = useMemo(() => {
    const held = new Map<string, { count: number; failing: boolean }>()
    for (const { storey, standing } of marked.values()) {
      if (storey === null) continue
      const before = held.get(storey)
      held.set(storey, { count: (before?.count ?? 0) + 1, failing: before?.failing === true || standing === 'fail' })
    }
    return held
  }, [marked])
  const row = (name: string | null, label: string) => {
    const count = name === null ? undefined : counts.get(name)
    return (
      <li key={name ?? ''}>
        <button
          type="button"
          data-testid="model-storey"
          aria-pressed={shown === name}
          onClick={() => onShow(name)}
          className={cn(
            'rounded-control flex min-h-7 w-full items-center justify-between gap-3 px-2.5 py-1 text-left text-xs transition-colors duration-quick pointer-coarse:min-h-11',
            FOCUS_RING,
            shown === name ? 'bg-foreground text-background' : 'hover:bg-hover',
          )}
        >
          <span className="truncate">{label}</span>
          {count && <span className={cn('font-semibold tabular-nums', count.failing && shown !== name && 'text-error')}>{count.count}</span>}
        </button>
      </li>
    )
  }
  return (
    <ol aria-label={t('modelView.storey')} className="bg-sheet/85 rounded-surface absolute top-2 left-2 flex max-h-[calc(100%-4rem)] max-w-44 flex-col overflow-y-auto p-1 shadow-sm backdrop-blur-sm">
      {row(null, t('modelView.allStoreys'))}
      {[...storeys].reverse().map(({ name }) => row(name, name))}
    </ol>
  )
}

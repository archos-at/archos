'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { Minimize2, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import { WHOLE_SHEET, zoomAround, zoomMoved, type Zoom } from './zoom'

export const SHEET_GLIDE = 'transition-transform duration-deliberate ease-move motion-reduce:transition-none'
const WHEEL_ZOOM = 0.01
const ZOOM_STEP = 1.6
const STILL_A_TAP = 4

export const share = (value: number): string => `${value * 100}%`

interface Finger {
  x: number
  y: number
}

/** Where one or two fingers hold the sheet, and how far apart they are. */
const gripOf = ([one, other = one]: readonly Finger[]): Finger & { spread: number } => ({
  x: (one.x + other.x) / 2,
  y: (one.y + other.y) / 2,
  spread: Math.hypot(one.x - other.x, one.y - other.y),
})

interface SheetStageProps {
  frame: RefObject<HTMLDivElement | null>
  zoom: Zoom
  onZoom: (zoom: Zoom) => void
  glides?: boolean
  onBareTap?: () => void
  children: ReactNode
  /** Drawn over the frame, at one size whatever the zoom. */
  over?: ReactNode
  testId: string
}

export function SheetStage({ frame, zoom, onZoom, glides = true, onBareTap, children, over, testId }: SheetStageProps) {
  const [held, setHeld] = useState(false)
  const fingers = useRef(new Map<number, Finger>())
  const pressedAt = useRef<Finger>({ x: 0, y: 0 })
  const hasMoved = useRef(false)
  const latest = useRef(zoom)
  const moving = zoom.scale > 1
  useLayoutEffect(() => {
    latest.current = zoom
  })

  const show = useCallback(
    (next: Zoom) => {
      latest.current = next
      onZoom(next)
    },
    [onZoom],
  )

  const wheel = useCallback(
    (event: WheelEvent) => {
      const box = frame.current?.getBoundingClientRect()
      if (!box || !event.ctrlKey) return
      event.preventDefault()
      show(zoomAround(latest.current, latest.current.scale * Math.exp(-event.deltaY * WHEEL_ZOOM), (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height))
    },
    [frame, show],
  )
  useEffect(() => {
    const element = frame.current
    element?.addEventListener('wheel', wheel, { passive: false })
    return () => element?.removeEventListener('wheel', wheel)
  }, [frame, wheel])

  const takeHold = (stage: HTMLElement) => {
    for (const id of fingers.current.keys()) stage.setPointerCapture(id)
    hasMoved.current = true
    setHeld(true)
  }
  const touch = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || fingers.current.size === 2) return
    if (fingers.current.size === 0) {
      hasMoved.current = false
      pressedAt.current = { x: event.clientX, y: event.clientY }
    }
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (fingers.current.size === 2) takeHold(event.currentTarget)
  }
  const drag = (event: PointerEvent<HTMLElement>) => {
    const box = frame.current?.getBoundingClientRect()
    if (!box || !fingers.current.has(event.pointerId)) return
    if (!hasMoved.current) {
      if (!moving || Math.hypot(event.clientX - pressedAt.current.x, event.clientY - pressedAt.current.y) <= STILL_A_TAP) return
      takeHold(event.currentTarget)
    }
    const before = gripOf([...fingers.current.values()])
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const after = gripOf([...fingers.current.values()])
    const grown = before.spread > 0 ? zoomAround(latest.current, (latest.current.scale * after.spread) / before.spread, (before.x - box.left) / box.width, (before.y - box.top) / box.height) : latest.current
    show(zoomMoved(grown, (before.x - after.x) / box.width, (before.y - after.y) / box.height))
  }
  const release = (event: PointerEvent<HTMLElement>) => {
    fingers.current.delete(event.pointerId)
    if (fingers.current.size === 0) setHeld(false)
  }
  const tap = ({ target }: MouseEvent<HTMLElement>) => {
    if (!hasMoved.current && target instanceof Element && !target.closest('button, [role=slider]')) onBareTap?.()
  }

  return (
    <div
      ref={frame}
      data-testid={testId}
      data-held={held || undefined}
      onPointerDown={touch}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      onClick={tap}
      className={cn('group/stage rounded-control relative overflow-hidden bg-white shadow-md select-none', moving ? 'cursor-grab touch-none active:cursor-grabbing' : 'touch-pan-y')}
    >
      <div
        className={cn('relative isolate origin-top-left', glides && !held && SHEET_GLIDE)}
        style={{ transform: `translate(${share(-zoom.x)}, ${share(-zoom.y)}) scale(${zoom.scale})` }}
      >
        {children}
      </div>
      {over}
    </div>
  )
}

/** Holds a pin of fixed size to a place on the zoomed sheet. */
export function OnSheet({ x, y, zoom, children }: { x: number; y: number; zoom: Zoom; children: ReactNode }) {
  return (
    <span
      className={cn('pointer-events-none absolute inset-0 group-data-held/stage:transition-none', SHEET_GLIDE)}
      style={{ transform: `translate(${share(x * zoom.scale - zoom.x)}, ${share(y * zoom.scale - zoom.y)})` }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </span>
  )
}

export function ZoomControls({ zoom, onZoom, onWhole }: { zoom: Zoom; onZoom: (zoom: Zoom) => void; onWhole: () => void }) {
  const t = useTranslations(mcpAppsCopy)
  return (
    <div className="flex items-center">
      {zoom.scale > WHOLE_SHEET.scale && (
        <Button variant="ghost" size="sm" data-testid="sheet-whole" onClick={onWhole} aria-label={t('sheet.whole')}>
          <Minimize2 aria-hidden className="sm:hidden" />
          <span className="max-sm:hidden">{t('sheet.whole')}</span>
        </Button>
      )}
      <Button variant="ghost" size="icon" data-testid="sheet-zoom-out" className={cn(zoom.scale > WHOLE_SHEET.scale && 'max-sm:hidden')} disabled={zoom.scale === 1} onClick={() => onZoom(zoomAround(zoom, zoom.scale / ZOOM_STEP))} aria-label={t('sheet.zoomOut')}>
        <Minus aria-hidden />
      </Button>
      <Button variant="ghost" size="icon" data-testid="sheet-zoom-in" onClick={() => onZoom(zoomAround(zoom, zoom.scale * ZOOM_STEP))} aria-label={t('sheet.zoomIn')}>
        <Plus aria-hidden />
      </Button>
    </div>
  )
}

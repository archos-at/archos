'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import { WHOLE_SHEET, zoomAround, zoomMoved, type Zoom } from './zoom'

export const SHEET_GLIDE = 'transition-transform duration-deliberate ease-in-out motion-reduce:transition-none'
const WHEEL_ZOOM = 0.01
const ZOOM_STEP = 1.6

export const share = (value: number): string => `${value * 100}%`

interface SheetStageProps {
  frame: RefObject<HTMLDivElement | null>
  zoom: Zoom
  onZoom: (zoom: Zoom) => void
  /** Drawn on the sheet: it grows with the zoom. */
  children: ReactNode
  /** Drawn over the frame: it keeps its size. */
  over?: ReactNode
  testId: string
}

export function SheetStage({ frame, zoom, onZoom, children, over, testId }: SheetStageProps) {
  const [held, setHeld] = useState(false)
  const last = useRef({ x: 0, y: 0 })
  const moving = zoom.scale > 1

  const wheel = useCallback(
    (event: WheelEvent) => {
      const box = frame.current?.getBoundingClientRect()
      if (!box || !event.ctrlKey) return
      event.preventDefault()
      onZoom(zoomAround(zoom, zoom.scale * Math.exp(-event.deltaY * WHEEL_ZOOM), (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height))
    },
    [frame, onZoom, zoom],
  )
  useEffect(() => {
    const element = frame.current
    element?.addEventListener('wheel', wheel, { passive: false })
    return () => element?.removeEventListener('wheel', wheel)
  }, [frame, wheel])

  const grab = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !moving) return
    event.currentTarget.setPointerCapture(event.pointerId)
    last.current = { x: event.clientX, y: event.clientY }
    setHeld(true)
  }
  const drag = (event: PointerEvent<HTMLElement>) => {
    const box = frame.current?.getBoundingClientRect()
    if (!held || !box) return
    onZoom(zoomMoved(zoom, (last.current.x - event.clientX) / box.width, (last.current.y - event.clientY) / box.height))
    last.current = { x: event.clientX, y: event.clientY }
  }

  return (
    <div
      ref={frame}
      data-testid={testId}
      data-held={held || undefined}
      onPointerDown={grab}
      onPointerMove={drag}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      className={cn('group/stage rounded-control relative overflow-hidden bg-white shadow-md select-none', moving ? 'cursor-grab touch-none active:cursor-grabbing' : 'touch-pan-y')}
    >
      <div
        className={cn('relative isolate origin-top-left', !held && SHEET_GLIDE)}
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
        <Button variant="ghost" size="sm" data-testid="sheet-whole" onClick={onWhole}>
          {t('sheet.whole')}
        </Button>
      )}
      <Button variant="ghost" size="icon" data-testid="sheet-zoom-out" disabled={zoom.scale === 1} onClick={() => onZoom(zoomAround(zoom, zoom.scale / ZOOM_STEP))} aria-label={t('sheet.zoomOut')}>
        <Minus aria-hidden />
      </Button>
      <Button variant="ghost" size="icon" data-testid="sheet-zoom-in" onClick={() => onZoom(zoomAround(zoom, zoom.scale * ZOOM_STEP))} aria-label={t('sheet.zoomIn')}>
        <Plus aria-hidden />
      </Button>
    </div>
  )
}

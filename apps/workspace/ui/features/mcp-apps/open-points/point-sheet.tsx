'use client'

import { useRef, useState } from 'react'
import { CommentPin } from '@/components/ui/comment-pin'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import type { ToolCaller } from '../host/call-tool'
import { usePagePicture } from '../host/page-pictures'
import { OnSheet, share, SheetStage, ZoomControls } from '../host/sheet-stage'
import { WHOLE_SHEET, zoomOnto, type Zoom } from '../host/zoom'
import { placeOf, type Point } from './points-of-result'

const LONG_SIDE = 2400
const CLOSEST = 2.4

const lookAt = (point: Point): Zoom => {
  const place = placeOf(point)
  if (!place) return WHOLE_SHEET
  const least = 0.45 / CLOSEST
  return zoomOnto({ x: place.x - Math.max(0, least - place.w) / 2, y: place.y - Math.max(0, least - place.h) / 2, w: Math.max(place.w, least), h: Math.max(place.h, least) })
}

interface PointSheetProps {
  app: ToolCaller
  points: readonly Point[]
  current: Point
  onPick: (point: Point) => void
}

/** The sheet the points stand on. A file that has no page to draw leaves the list alone. */
export function PointSheet({ app, points, current, onPick }: PointSheetProps) {
  const t = useTranslations(mcpAppsCopy)
  const frame = useRef<HTMLDivElement>(null)
  const [look, setLook] = useState<{ at: string; zoom: Zoom }>({ at: current.id, zoom: WHOLE_SHEET })
  const picture = usePagePicture(app, 'open-points-page', { id: current.documentId, page: current.page }, LONG_SIDE)
  if (look.at !== current.id) setLook({ at: current.id, zoom: lookAt(current) })
  if (picture.state === 'missing') return null
  const setZoom = (zoom: Zoom) => setLook({ at: current.id, zoom })
  const { zoom } = look
  return (
    <figure className="bg-desk rounded-surface flex flex-col gap-2 p-3" data-testid="point-sheet">
      {picture.state === 'loading' ? (
        <div aria-hidden className="bg-sheet rounded-control aspect-[1.414] w-full animate-skeleton-shimmer shadow-sm motion-reduce:animate-none" />
      ) : (
        <SheetStage
          frame={frame}
          zoom={zoom}
          onZoom={setZoom}
          testId="point-sheet-stage"
          over={points.map((point) => {
            const place = placeOf(point)
            if (!place) return null
            const area = place.w > 0
            return (
              <OnSheet key={point.id} x={place.x + place.w} y={place.y} zoom={zoom}>
                <CommentPin
                  number={point.number}
                  done={point.status === 'resolved'}
                  proposed={point.status === 'proposed'}
                  active={point.id === current.id}
                  onPlan
                  tabIndex={-1}
                  title={point.body}
                  aria-label={t('openPoints.show', { number: point.number })}
                  data-testid="point-sheet-pin"
                  onClick={() => (point.id === current.id ? setZoom(zoom.scale > 1 ? WHOLE_SHEET : lookAt(point)) : onPick(point))}
                  className={cn('pointer-events-auto absolute -translate-y-full', area && '-translate-x-1/2 translate-y-[-50%]')}
                />
              </OnSheet>
            )
          })}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL in a host's frame; there is no image optimizer there */}
          <img src={picture.src} alt={t('openPoints.place', { document: current.documentName, page: current.page })} draggable={false} className="block h-auto w-full" />
          {points.map((point) => {
            const place = placeOf(point)
            if (!place || place.w === 0) return null
            return (
              <span
                key={point.id}
                aria-hidden
                className={cn('rounded-inline bg-paper-ink/6 pointer-events-none absolute transition-opacity duration-quick', point.id !== current.id && 'opacity-50')}
                style={{ left: share(place.x), top: share(place.y), width: share(place.w), height: share(place.h), outline: `${1.5 / zoom.scale}px solid var(--paper-ink)` }}
              />
            )
          })}
        </SheetStage>
      )}
      <figcaption className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span className="min-w-0 truncate">{t('openPoints.place', { document: current.documentName, page: current.page })}</span>
        <ZoomControls zoom={zoom} onZoom={setZoom} onWhole={() => setZoom(WHOLE_SHEET)} />
      </figcaption>
    </figure>
  )
}

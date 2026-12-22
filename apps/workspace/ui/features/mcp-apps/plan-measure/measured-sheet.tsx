'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/react-with-deps'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import type { HostApp } from '../host/host-app'
import { usePagePicture } from '../host/page-pictures'
import { OnSheet, SheetStage, ZoomControls } from '../host/sheet-stage'
import { WHOLE_SHEET, type Zoom } from '../host/zoom'
import type { Mark, MeasuredPlace, TagSeat, Tone } from './measured-of-result'

const LONG_SIDE = 3000
const TAG_PIXELS = 84
const INK: Readonly<Record<Tone, string>> = { plain: 'var(--paper-ink)', differs: 'var(--paper-error)', open: 'var(--paper-ink)' }

const SEATS: Readonly<Record<TagSeat['seat'], string>> = { on: '-translate-y-1/2', below: 'mt-1', above: '-mt-1 -translate-y-full' }

export interface Tag extends TagSeat {
  id: number
  tone: Tone
  text: string
  /** How much of the page's width the measured thing takes: a narrow room shows its tag once the person is close. */
  width?: number
}

interface MeasuredSheetProps {
  app: HostApp
  hostContext: McpUiHostContext | undefined
  place: MeasuredPlace
  marks: readonly Mark[]
  tags: readonly Tag[]
  picked: number | null
  onPick: (id: number) => void
  zoom: Zoom
  onZoom: (zoom: Zoom) => void
}

/** The page with what was measured drawn on it. Without a picture of the page the reading below still stands. */
export function MeasuredSheet({ app, hostContext, place, marks, tags, picked, onPick, zoom, onZoom }: MeasuredSheetProps) {
  const t = useTranslations(mcpAppsCopy)
  const frame = useRef<HTMLDivElement>(null)
  const picture = usePagePicture(app, 'plan-measure-page', { id: place.documentId, page: place.page }, LONG_SIDE)
  const drawn = picture.state === 'drawn'
  const [frameWidth, setFrameWidth] = useState(0)
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(() => setFrameWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [drawn])
  const hasRoom = ({ width }: Tag) => width === undefined || frameWidth === 0 || width * frameWidth * zoom.scale >= TAG_PIXELS
  const shownTags = tags.filter((tag) => tag.id === picked || tag.tone === 'differs' || hasRoom(tag))
  const fullscreen = hostContext?.displayMode === 'fullscreen'
  const mayEnlarge = hostContext?.availableDisplayModes?.includes('fullscreen') ?? false
  if (picture.state === 'missing') return <p className="text-muted-foreground text-sm">{t('planMeasure.undrawn')}</p>
  return (
    <figure className="bg-desk rounded-surface flex min-w-0 flex-col gap-2 self-start p-3" data-testid="measured-sheet">
      {picture.state === 'loading' ? (
        <div aria-hidden className="bg-sheet rounded-control aspect-[1.414] w-full animate-skeleton-shimmer shadow-sm motion-reduce:animate-none" />
      ) : (
        <SheetStage
          frame={frame}
          zoom={zoom}
          onZoom={onZoom}
          testId="measured-stage"
          over={
            <>
              {marks.filter((mark) => !mark.closed).flatMap((mark) => mark.points.map(([x, y], index) => (
                <OnSheet key={`${mark.id}-${index}`} x={x} y={y} zoom={zoom}>
                  <span aria-hidden className="bg-paper-ink border-paper-ink-foreground absolute size-2.5 -translate-1/2 rounded-full border-2" />
                </OnSheet>
              )))}
              {shownTags.map((tag) => (
                <OnSheet key={tag.id} x={tag.at[0]} y={tag.at[1]} zoom={zoom}>
                  <SheetTag data-testid="measured-tag" seat={tag.seat} tone={tag.tone} active={tag.id === picked} onClick={() => onPick(tag.id)}>
                    {tag.text}
                  </SheetTag>
                </OnSheet>
              ))}
            </>
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL in a host's frame; there is no image optimizer there */}
          <img src={picture.src} alt={t('planMeasure.pageAlt', { page: place.page })} draggable={false} className="block h-auto w-full" />
          <svg aria-hidden viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full overflow-visible" data-testid="measured-marks">
            {marks.map((mark) => (
              <Outline key={mark.id} mark={mark} scale={zoom.scale} faded={picked !== null && picked !== mark.id} active={picked === mark.id} />
            ))}
          </svg>
        </SheetStage>
      )}
      <figcaption className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span>{t('planMeasure.page', { page: place.page })}</span>
        <span className="flex items-center">
          <ZoomControls zoom={zoom} onZoom={onZoom} onWhole={() => onZoom(WHOLE_SHEET)} />
          {mayEnlarge && (
            <Button
              variant="ghost"
              size="icon"
              data-testid="measured-enlarge"
              aria-label={t(fullscreen ? 'planMeasure.smaller' : 'planMeasure.larger')}
              onClick={() => void app.requestDisplayMode({ mode: fullscreen ? 'inline' : 'fullscreen' })}
            >
              {fullscreen ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
            </Button>
          )}
        </span>
      </figcaption>
    </figure>
  )
}

function Outline({ mark, scale, faded, active }: { mark: Mark; scale: number; faded: boolean; active: boolean }) {
  const ink = INK[mark.tone]
  return (
    <path
      d={`M${mark.points.map((point) => point.join(' ')).join('L')}${mark.closed ? 'Z' : ''}`}
      data-tone={mark.tone}
      className={cn('transition-opacity duration-quick', faded && 'opacity-35')}
      fill={mark.closed ? ink : 'none'}
      fillOpacity={active ? 0.16 : 0.07}
      stroke={ink}
      strokeWidth={(active ? 3 : 2) / scale}
      strokeDasharray={mark.tone === 'open' ? `${6 / scale} ${4 / scale}` : undefined}
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  )
}

function SheetTag({ seat, tone, active, onClick, children, 'data-testid': testId }: { 'data-testid': string; seat: TagSeat['seat']; tone: Tone; active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      data-testid={testId}
      onClick={onClick}
      style={{ backgroundColor: INK[tone] }}
      className={cn(
        'text-paper-ink-foreground rounded-inline pointer-events-auto absolute -translate-x-1/2 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums shadow-sm',
        SEATS[seat],
        active && 'z-10 ring-2 ring-paper-ink-foreground',
      )}
    >
      {children}
    </button>
  )
}

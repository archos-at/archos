'use client'

import { useId, useRef } from 'react'
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/react-with-deps'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import { EnlargeButton } from '../host/enlarge-button'
import type { HostApp } from '../host/host-app'
import { OnSheet, SheetStage, ZoomControls } from '../host/sheet-stage'
import { useFrameWidth } from '../host/use-frame-width'
import { WHOLE_SHEET, type Zoom } from '../host/zoom'
import { metresOf } from './figures'
import { barOf, pathOf, widthOf, type Parcel, type Point, type Setback, type SitePlan } from './plan-of-result'

const NUMBER_PIXELS = 34
const TALLEST_REM = 30

type Drawn = Pick<Setback, 'metres' | 'from' | 'to'> & { key: string; short: boolean }

interface SiteSheetProps {
  app: HostApp
  hostContext: McpUiHostContext | undefined
  plan: SitePlan
  gaps: readonly Drawn[]
  busy: boolean
  onParcel: (parcel: Parcel) => void
  zoom: Zoom
  onZoom: (zoom: Zoom) => void
}

/** The site as an architect draws it: the parcel white, its neighbours washed, buildings solid, north up. */
export function SiteSheet({ app, hostContext, plan, gaps, busy, onParcel, zoom, onZoom }: SiteSheetProps) {
  const t = useTranslations(mcpAppsCopy)
  const frame = useRef<HTMLDivElement>(null)
  const frameWidth = useFrameWidth(frame)
  const perMetre = (frameWidth * zoom.scale) / plan.width
  const seatOf = ([x, y]: Point) => ({ x: x / plan.width, y: y / plan.height })
  return (
    <figure className="bg-desk rounded-surface flex min-w-0 flex-col gap-2 self-start p-3" data-testid="site-sheet" aria-busy={busy}>
      <div className="mx-auto w-full" style={{ maxWidth: `${(TALLEST_REM * plan.width) / plan.height}rem` }}>
        <SheetStage
          frame={frame}
          zoom={zoom}
          onZoom={onZoom}
          testId="site-stage"
          over={
            <>
              {plan.parcels.filter((parcel) => parcel.number === plan.subject?.number || widthOf(parcel.rings) * perMetre >= NUMBER_PIXELS).map((parcel) => (
                <OnSheet key={parcel.number} {...seatOf(parcel.seat)} zoom={zoom}>
                  <ParcelNumber parcel={parcel} subject={parcel.number === plan.subject?.number} onOpen={() => onParcel(parcel)} />
                </OnSheet>
              ))}
              {gaps.map((gap) => (
                <GapFigure key={gap.key} gap={gap} seatOf={seatOf} zoom={zoom} />
              ))}
              {perMetre > 0 && <ScaleBar perMetre={perMetre} />}
              <NorthArrow />
            </>
          }
        >
          <Drawing plan={plan} gaps={gaps} scale={zoom.scale} onParcel={onParcel} />
        </SheetStage>
      </div>
      <figcaption className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span>{t(`sitePlan.basis.${plan.basis}`)}</span>
        <span className="flex shrink-0 items-center">
          <ZoomControls zoom={zoom} onZoom={onZoom} onWhole={() => onZoom(WHOLE_SHEET)} />
          <EnlargeButton app={app} hostContext={hostContext} />
        </span>
      </figcaption>
    </figure>
  )
}

function Drawing({ plan, gaps, scale, onParcel }: Pick<SiteSheetProps, 'plan' | 'gaps' | 'onParcel'> & { scale: number }) {
  const t = useTranslations(mcpAppsCopy)
  const hatch = useId()
  const step = plan.width / 90
  const { subject, buildable } = plan
  const own = plan.parcels.find((parcel) => parcel.number === subject?.number)
  const line = (pixels: number) => ({ strokeWidth: pixels / scale, vectorEffect: 'non-scaling-stroke' as const, strokeLinejoin: 'round' as const })
  return (
    <svg role="img" aria-label={t('sitePlan.alt')} viewBox={`0 0 ${plan.width} ${plan.height}`} className="text-paper-ink block h-auto w-full" data-testid="site-drawing">
      <defs>
        <pattern id={hatch} width={step} height={step} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d={`M0 0V${step}`} stroke="currentColor" strokeWidth={step / 6} opacity={0.45} />
        </pattern>
      </defs>
      {plan.parcels.map((parcel) => (
        <path
          key={parcel.number}
          d={pathOf(parcel.rings)}
          fillRule="evenodd"
          fill="currentColor"
          fillOpacity={parcel === own || !subject ? 0 : 0.05}
          stroke="currentColor"
          strokeOpacity={0.45}
          {...line(1)}
          className={cn(parcel !== own && 'cursor-pointer transition-[fill-opacity] duration-quick hover:[fill-opacity:0.12]')}
          pointerEvents="all"
          onClick={parcel === own ? undefined : () => onParcel(parcel)}
        />
      ))}
      {buildable && buildable.rings.length > 0 && (
        <path d={pathOf(buildable.rings)} fillRule="evenodd" fill={`url(#${hatch})`} stroke="currentColor" strokeDasharray={`${8 / scale} ${4 / scale}`} {...line(1.5)} pointerEvents="none" data-testid="site-buildable" />
      )}
      {plan.buildings.map((building) => {
        const standing = !subject || subject.setbacks.some((setback) => setback.building === building.number)
        return <path key={building.number} d={pathOf(building.rings)} fillRule="evenodd" fill="currentColor" fillOpacity={standing ? 0.82 : 0.22} pointerEvents="none" data-testid="site-building" />
      })}
      {own && <path d={pathOf(own.rings)} fill="none" stroke="currentColor" {...line(3)} pointerEvents="none" data-testid="site-subject" />}
      {gaps.map(({ key, from, to, short }) => (
        <path key={key} d={`M${from.join(' ')}L${to.join(' ')}`} stroke={short ? 'var(--paper-error)' : 'currentColor'} {...line(1.5)} pointerEvents="none" data-testid="site-gap" />
      ))}
    </svg>
  )
}

function ParcelNumber({ parcel, subject, onOpen }: { parcel: Parcel; subject: boolean; onOpen: () => void }) {
  if (subject) return <span className="text-paper-ink absolute -translate-1/2 rounded-inline bg-paper-ink-foreground/85 px-1 text-sm font-medium whitespace-nowrap">{parcel.number}</span>
  return (
    <button type="button" tabIndex={-1} aria-hidden data-testid="site-parcel-number" onClick={onOpen} className="text-paper-ink rounded-inline pointer-events-auto absolute -translate-1/2 bg-paper-ink-foreground/85 px-1 text-xs hover:underline whitespace-nowrap">
      {parcel.number}
    </button>
  )
}

function GapFigure({ gap, seatOf, zoom }: { gap: Drawn; seatOf: (at: Point) => { x: number; y: number }; zoom: Zoom }) {
  const { locale } = useLocale()
  const middle: Point = [(gap.from[0] + gap.to[0]) / 2, (gap.from[1] + gap.to[1]) / 2]
  const upright = Math.abs(gap.to[1] - gap.from[1]) > Math.abs(gap.to[0] - gap.from[0])
  const ink = { backgroundColor: gap.short ? 'var(--paper-error)' : 'var(--paper-ink)' }
  return (
    <>
      {[gap.from, gap.to].map((end, index) => (
        <OnSheet key={index} {...seatOf(end)} zoom={zoom}>
          <span aria-hidden className="absolute h-3 w-0.5 -translate-1/2 rotate-45" style={ink} />
        </OnSheet>
      ))}
      <OnSheet {...seatOf(middle)} zoom={zoom}>
        <span style={ink} className={cn('text-paper-ink-foreground rounded-inline absolute px-1.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums shadow-sm', upright ? 'ml-2 -translate-y-1/2' : '-mt-2 -translate-x-1/2 -translate-y-full')} data-testid="site-gap-figure">
          {metresOf(gap.metres, locale)}
        </span>
      </OnSheet>
    </>
  )
}

function ScaleBar({ perMetre }: { perMetre: number }) {
  const metres = barOf(perMetre)
  return (
    <span aria-hidden className="text-paper-ink pointer-events-none absolute bottom-2 left-3 flex flex-col gap-0.5 rounded-inline bg-paper-ink-foreground/85 px-1 text-xs tabular-nums" data-testid="site-scale-bar">
      {metres} m
      <span className="border-paper-ink block h-1.5 border-x border-b" style={{ width: metres * perMetre }} />
    </span>
  )
}

function NorthArrow() {
  return (
    <svg aria-hidden viewBox="0 0 24 34" className="text-paper-ink pointer-events-none absolute top-2 right-3 h-9 w-6">
      <path d="M12 12L18 32L12 27L6 32Z" fill="currentColor" />
      <path d="M8.5 9V1.5L15.5 9V1.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

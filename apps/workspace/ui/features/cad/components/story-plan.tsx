'use client'

import { useCallback, useMemo, useState, type JSX, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { useRenderedWidth } from '../hooks/use-rendered-width'
import { anchorsOf, LINE, placeLabels, sameElement } from '../lib/plan-labels'
import { frameOf, joinCorners, pathOf, viewBoxIn, WIDTH, type Frame, type PlanShape, type StoryPlan as Plan } from '../lib/plan-shapes'
import { FADE, INK, isHollow, type PlanTone } from '../lib/plan-tones'
import { Pointed, Presses, Ticks, ticksOf, type PlanElement } from './plan-presses'

const THINNEST_WALL = 5
const CLOSER = 2.2
const EASY_TO_HIT = 12

export interface StoryPlanProps {
  plan: Plan
  label: string
  toneOf: (shape: PlanShape) => PlanTone | null
  words?: ReadonlyMap<string, readonly string[]>
  /** Elements the change is known to have reached. */
  confirmed?: ReadonlySet<string>
  pointed?: ReadonlySet<string>
  elements?: ReadonlyMap<string, PlanElement>
  onToggle?: (guid: string) => void
  onRest?: (guid: string | null) => void
  room?: number
  framedBy?: readonly PlanShape[]
  /** One line under the plan. */
  children?: ReactNode
}

const SMALLEST_WRITING = 2.2
const unitOf = (width: number | null): number =>
  width === null ? 1 : Math.min(SMALLEST_WRITING, Math.max(1, WIDTH / width))

const NO_WORDS: ReadonlyMap<string, readonly string[]> = new Map()

/** The story as a small plan: what changes in colour, the rest in thin grey. Its elements can be pressed. */
export function StoryPlan({
  plan,
  label,
  toneOf,
  words = NO_WORDS,
  confirmed,
  pointed,
  elements,
  onToggle,
  onRest,
  room = 0,
  framedBy = plan.shapes,
  children,
}: StoryPlanProps): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const [closer, setCloser] = useState(false)
  const shapes = useMemo(() => joinCorners(plan.shapes), [plan.shapes])
  const frame = useMemo(() => frameOf(framedBy, closer ? CLOSER : 1), [closer, framedBy])
  const rendered = useRenderedWidth()
  const unit = unitOf(rendered.width)
  const placed = useMemo(
    () => (frame ? placeLabels(shapes, words, frame, unit, (guid) => confirmed?.has(sameElement(guid)) === false) : { labels: [], dots: [] }),
    [confirmed, frame, shapes, unit, words]
  )
  const outlineOf = useCallback((shape: PlanShape) => (frame ? shape.points.map(frame.at) : []), [frame])
  if (!frame) return null
  const pressable = elements?.size ?? 0
  const labelled = new Set(placed.labels.map(({ guid }) => sameElement(guid)))
  const ticks = confirmed
    ? ticksOf(elementsOf(plan.shapes, toneOf), confirmed, outlineOf).filter(
        ({ guid, room, known }) => room || !known || !labelled.has(guid)
      )
    : []
  const anchors = anchorsOf(shapes, { ...placed, dots: [...placed.dots, ...ticks] }, frame, unit)
  const zooms = closer || placed.dots.length > 0 || pressable > EASY_TO_HIT
  const toned = shapes.map((shape) => ({ shape, tone: toneOf(shape) }))
  const toneAt = new Map(toned.map(({ shape, tone }) => [sameElement(shape.guid ?? ''), tone]))
  return (
    <div ref={rendered.ref} className="relative mx-auto w-full max-w-[26rem]">
      <div
        key={closer ? 'closer' : 'whole'}
        ref={toItsMiddle}
        className={cn(closer && 'max-h-[19rem] overflow-auto overscroll-contain')}
      >
        <svg
          viewBox={viewBoxIn(closer ? 0 : room, frame.width, frame.height)}
          className="block h-auto"
          style={{ width: closer ? `${CLOSER * 100}%` : '100%' }}
          role="group"
          aria-label={label}
          data-testid="cad-story-plan"
          data-card-look="plan"
        >
          <g aria-hidden>
            <Outlines toned={toned} frame={frame} />
            {anchors.map(({ name, at: [x, y] }) => (
              <text
                key={`${x} ${y}`}
                x={x}
                y={y + 3.5 * unit}
                textAnchor="middle"
                fontSize={10 * unit}
                className="fill-muted-foreground"
              >
                {name}
              </text>
            ))}
            {placed.dots.map(({ guid, at: [x, y] }) => {
              const tone = toneAt.get(sameElement(guid))
              return tone ? (
                <circle
                  key={guid}
                  cx={x}
                  cy={y}
                  r="5"
                  className={cn(
                    tone === 'stays' ? 'fill-background' : 'stroke-background',
                    FADE,
                    INK[tone]
                  )}
                  fill={tone === 'stays' ? undefined : 'currentColor'}
                  stroke={tone === 'stays' ? 'currentColor' : undefined}
                  strokeWidth="1.5"
                />
              ) : null
            })}
            {placed.labels.map(({ guid, at: [x, y], from }) => from && (
              <line
                key={guid}
                x1={from[0]}
                y1={from[1]}
                x2={x}
                y2={y}
                className="stroke-foreground"
                strokeOpacity="0.5"
                strokeWidth={unit}
                data-testid="cad-plan-leader"
              />
            ))}
            {placed.labels.map(({ guid, at: [x, y], lines }) => (
              <text
                key={guid}
                textAnchor="middle"
                fontSize={11 * unit}
                className={cn(
                  'stroke-background font-semibold',
                  toneAt.get(sameElement(guid)) === 'stays'
                    ? 'fill-muted-foreground'
                    : 'fill-foreground'
                )}
                strokeWidth={3 * unit}
                paintOrder="stroke"
              >
                {lines.map((line, index) => (
                  <tspan key={index} x={x} y={y + (4 + (index - (lines.length - 1) / 2) * LINE) * unit}>
                    {line}
                  </tspan>
                ))}
              </text>
            ))}
            <Ticks ticks={ticks} />
            {pointed && <Pointed shapes={shapes} outlineOf={outlineOf} pointed={pointed} />}
          </g>
          {elements && onToggle && (
            <Presses
              shapes={shapes}
              outlineOf={outlineOf}
              elements={elements}
              onToggle={onToggle}
              onRest={onRest}
            />
          )}
        </svg>
      </div>
      {(zooms || children) && (
        <div className="text-meta text-muted-foreground mt-1 flex min-h-8 flex-wrap items-center justify-center gap-x-[16px] pr-[36px]">
          {children}
        </div>
      )}
      {zooms && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-0 bottom-0 size-8"
          aria-label={t(closer ? 'plan.whole' : 'plan.closer')}
          title={t(closer ? 'plan.whole' : 'plan.closer')}
          onClick={() => setCloser(!closer)}
          data-attr="cad-plan-zoom"
        >
          {closer ? <Minus aria-hidden /> : <Plus aria-hidden />}
        </Button>
      )}
    </div>
  )
}

const toItsMiddle = (view: HTMLElement | null): void => {
  if (!view) return
  view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2
  view.scrollTop = (view.scrollHeight - view.clientHeight) / 2
}

export const elementsOf = (
  shapes: readonly PlanShape[],
  toneOf: (shape: PlanShape) => PlanTone | null
): PlanShape[] => shapes.filter((shape) => shape.guid !== null && toneOf(shape) !== null)

interface Toned {
  shape: PlanShape
  tone: PlanTone | null
}

const FLOORS: ReadonlySet<string> = new Set(['Zone', 'Slab', 'Roof', 'Mesh'])
const isFloor = ({ type, closed }: PlanShape): boolean => closed && FLOORS.has(type)
const isOpening = ({ type }: PlanShape): boolean => type === 'Door' || type === 'Window'

function Outlines({ toned, frame }: { toned: readonly Toned[]; frame: Frame }): JSX.Element {
  const draw = ({ points, closed }: PlanShape): string => pathOf(points.map(frame.at), closed)
  const floors = toned.filter(({ shape, tone }) => tone === null && isFloor(shape))
  const rooms = toned.filter(({ shape, tone }) => shape.type === 'Zone' && tone !== null)
  const built = toned.filter(
    ({ shape, tone }) => shape.type !== 'Zone' && !(tone === null && isFloor(shape))
  )
  const grey = built.filter(({ shape, tone }) => tone === null && !isOpening(shape))
  const gaps = built.filter(({ shape, tone }) => tone === null && isOpening(shape))
  const quiet = built.filter(({ tone }) => tone === 'quiet')
  const told = built.filter(({ tone }) => tone !== null && tone !== 'quiet')
  const order = (tone: PlanTone | null): number => (tone === 'stays' ? 0 : 1)
  return (
    <>
      <g className="text-muted-foreground" opacity="0.06">
        {floors.map(({ shape }, index) => (
          <path key={index} d={draw(shape)} fill="currentColor" />
        ))}
      </g>
      {rooms.map(({ shape, tone }, index) => (
        <path
          key={index}
          d={draw(shape)}
          data-tone={tone ?? undefined}
          className={cn(FADE, tone && INK[tone])}
          style={{ color: shape.color }}
          fill="currentColor"
          fillOpacity={tone === 'stays' ? 0.07 : isHollow(tone) ? 0.1 : 0.22}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray={tone === 'stays' ? '4 3' : undefined}
        />
      ))}
      <g className="text-muted-foreground" opacity="0.32">
        {grey.map(({ shape }, index) => (
          <path
            key={index}
            d={draw(shape)}
            fill={shape.closed ? 'currentColor' : 'none'}
            stroke={shape.closed ? 'none' : 'currentColor'}
          />
        ))}
      </g>
      <g className={INK.quiet} opacity="0.6">
        {quiet.map(({ shape }, index) => (
          <path
            key={index}
            d={draw(shape)}
            data-tone="quiet"
            fill={shape.closed ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth={strokeFor(shape, frame.scale)}
          />
        ))}
      </g>
      {[...told]
        .sort((a, b) => order(a.tone) - order(b.tone))
        .map(({ shape, tone }, index) =>
          tone === 'stays' ? (
            <path
              key={index}
              d={draw(shape)}
              data-tone={tone}
              className="stroke-muted-foreground fill-background"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
          ) : (
            <path
              key={index}
              d={draw(shape)}
              data-tone={tone ?? undefined}
              className={cn(FADE, tone && INK[tone])}
              style={{ color: shape.color }}
              fill={shape.closed && tone !== 'unlike' && tone !== 'plain' ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth={tone === 'unlike' || tone === 'plain' ? 1.75 : strokeFor(shape, frame.scale)}
              strokeLinejoin="miter"
            />
          )
        )}
      {gaps.map(({ shape }, index) => (
        <path key={index} d={draw(shape)} className="fill-background" opacity="0.72" />
      ))}
    </>
  )
}

function strokeFor({ points, closed, type }: PlanShape, scale: number): number {
  if (!closed) return 2
  if (type !== 'Wall') return 1.5
  const sides = points.map((point, index) => {
    const next = points[(index + 1) % points.length]
    return Math.hypot(next[0] - point[0], next[1] - point[1])
  })
  return Math.max(0.8, THINNEST_WALL - Math.min(...sides) * scale)
}

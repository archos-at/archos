'use client'

import {
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { anchorsOf, LINE, placeLabels, sameElement } from '../lib/plan-labels'
import {
  aroundTheStory,
  boxOf,
  distanceTo,
  frameOf,
  joinCorners,
  pathOf,
  type Frame,
  type PlanShape,
  type Point,
  type StoryPlan as Plan,
} from '../lib/plan-shapes'

export type PlanTone = 'changes' | 'unlike' | 'stays' | 'conflict' | 'done' | 'removed' | 'added' | 'quiet'

const INK: Record<PlanTone, string> = {
  changes: 'text-info',
  unlike: 'text-info',
  stays: 'text-muted-foreground',
  conflict: 'text-warning',
  done: 'text-success',
  removed: 'text-(--data-series-4)',
  added: 'text-(--data-series-8)',
  quiet: 'text-muted-foreground',
}

const THINNEST_WALL = 5
const THUMB = 26
const CLOSER = 2.2
const EASY_TO_HIT = 12
const FADE = 'duration-quick transition-[color] ease-out motion-reduce:transition-none'

export interface PlanElement {
  guid: string
  name: string
  ticked: boolean
}

export interface StoryPlanProps {
  plan: Plan
  label: string
  toneOf: (shape: PlanShape) => PlanTone | null
  words?: ReadonlyMap<string, readonly string[]>
  /** Elements the change is known to have reached. */
  confirmed?: ReadonlySet<string>
  elements?: ReadonlyMap<string, PlanElement>
  onToggle?: (guid: string) => void
  onRest?: (guid: string | null) => void
  /** One line under the plan. */
  children?: ReactNode
}

const NO_WORDS: ReadonlyMap<string, readonly string[]> = new Map()

/** The story as a small plan: what changes in colour, the rest in thin grey. Its elements can be pressed. */
export function StoryPlan({
  plan,
  label,
  toneOf,
  words = NO_WORDS,
  confirmed,
  elements,
  onToggle,
  onRest,
  children,
}: StoryPlanProps): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const [closer, setCloser] = useState(false)
  const shapes = useMemo(() => joinCorners(plan.shapes), [plan.shapes])
  const frame = useMemo(() => frameOf(plan.shapes, closer ? CLOSER : 1), [closer, plan.shapes])
  const placed = useMemo(
    () => (frame ? placeLabels(shapes, words, frame, closer) : { labels: [], dots: [] }),
    [closer, frame, shapes, words]
  )
  if (!frame) return null
  const pressable = elements?.size ?? 0
  const ticks = confirmed ? ticksOf(elementsOf(plan.shapes, toneOf), confirmed, frame) : []
  const anchors = anchorsOf(shapes, { ...placed, dots: [...placed.dots, ...ticks] }, frame)
  const zooms = closer || placed.dots.length > 0 || pressable > EASY_TO_HIT
  const toned = shapes.map((shape) => ({ shape, tone: toneOf(shape) }))
  const toneAt = new Map(toned.map(({ shape, tone }) => [sameElement(shape.guid ?? ''), tone]))
  return (
    <div className="relative mx-auto w-full max-w-[26rem]">
      <div
        key={closer ? 'closer' : 'whole'}
        ref={toItsMiddle}
        className={cn(closer && 'max-h-[19rem] overflow-auto overscroll-contain')}
      >
        <svg
          viewBox={`0 0 ${frame.width} ${frame.height.toFixed(0)}`}
          className="block h-auto"
          style={{ width: closer ? `${CLOSER * 100}%` : '100%' }}
          role="group"
          aria-label={label}
          data-testid="cad-story-plan"
        >
          <g aria-hidden>
            <Outlines toned={toned} frame={frame} />
            {anchors.map(({ name, at: [x, y] }) => (
              <text
                key={`${x} ${y}`}
                x={x}
                y={y + 3.5}
                textAnchor="middle"
                className="fill-muted-foreground text-[10px]"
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
            {placed.labels.map(({ guid, at: [x, y], lines }) => (
              <text
                key={guid}
                textAnchor="middle"
                className={cn(
                  'stroke-background text-[11px] font-semibold',
                  toneAt.get(sameElement(guid)) === 'stays'
                    ? 'fill-muted-foreground'
                    : 'fill-foreground'
                )}
                strokeWidth="3"
                paintOrder="stroke"
              >
                {lines.map((line, index) => (
                  <tspan key={index} x={x} y={y + 4 + (index - (lines.length - 1) / 2) * LINE}>
                    {line}
                  </tspan>
                ))}
              </text>
            ))}
            <Ticks ticks={ticks} />
          </g>
          {elements && onToggle && (
            <Presses
              shapes={shapes}
              frame={frame}
              elements={elements}
              onToggle={onToggle}
              onRest={onRest}
            />
          )}
        </svg>
      </div>
      {(zooms || children) && (
        <div className="text-meta text-muted-foreground mt-1 flex min-h-8 items-center justify-center gap-x-4 px-9">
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

const elementsOf = (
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
          fill="currentColor"
          fillOpacity={tone === 'stays' ? 0.07 : tone === 'unlike' ? 0.1 : 0.22}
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
              fill={shape.closed && tone !== 'unlike' ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth={tone === 'unlike' ? 1.75 : strokeFor(shape, frame.scale)}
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

interface Tick {
  guid: string
  at: Point
  known: boolean
}

const ticksOf = (
  shapes: readonly PlanShape[],
  confirmed: ReadonlySet<string>,
  frame: Frame
): Tick[] =>
  shapes.map((shape) => {
    const guid = sameElement(shape.guid ?? '')
    const box = boxOf(shape.points.map(frame.at))
    const below = shape.type === 'Zone' ? 16 : 0
    return {
      guid,
      at: [(box.left + box.right) / 2, (box.bottom + box.top) / 2 + below],
      known: confirmed.has(guid),
    }
  })

function Ticks({ ticks }: { ticks: readonly Tick[] }): JSX.Element {
  return (
    <>
      {ticks.map(({ guid, at: [x, y], known }) => (
        <g
          key={guid}
          transform={`translate(${x} ${y})`}
          className={known ? 'text-success' : 'text-warning'}
          data-testid={known ? 'cad-plan-tick' : 'cad-plan-unconfirmed'}
        >
          <circle
            r="6.5"
            className={known ? 'stroke-background' : 'fill-background'}
            fill={known ? 'currentColor' : undefined}
            stroke={known ? undefined : 'currentColor'}
            strokeWidth="1.5"
          />
          {known && (
            <path
              d="M-2.8 .2L-.8 2.2L3 -2"
              fill="none"
              className="stroke-background"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </g>
      ))}
    </>
  )
}

function Presses({
  shapes,
  frame,
  elements,
  onToggle,
  onRest,
}: {
  shapes: readonly PlanShape[]
  frame: Frame
  elements: ReadonlyMap<string, PlanElement>
  onToggle: (guid: string) => void
  onRest?: (guid: string | null) => void
}): JSX.Element {
  const pressable = useMemo(
    () =>
      aroundTheStory(
        shapes.flatMap((shape) => {
          const element = shape.guid ? elements.get(sameElement(shape.guid)) : undefined
          return element ? [{ shape, element, points: shape.points.map(frame.at) }] : []
        })
      ),
    [elements, frame, shapes]
  )
  const [stop, setStop] = useState(0)
  const group = useRef<SVGGElement>(null)
  const current = Math.min(stop, pressable.length - 1)

  const nearestTo = (event: MouseEvent | PointerEvent, own: number): number => {
    const matrix = group.current?.getScreenCTM?.()
    if (!matrix) return own
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const at: Point = [x, y]
    let best = own
    let distance = distanceTo(pressable[own].points, at)
    pressable.forEach(({ points }, index) => {
      const other = distanceTo(points, at)
      if (other < distance) [best, distance] = [index, other]
    })
    return best
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
    if (event.key === ' ' || event.key === 'Enter') onToggle(pressable[current].element.guid)
    else if (forward || back) {
      const next = (current + (forward ? 1 : -1) + pressable.length) % pressable.length
      setStop(next)
      group.current?.querySelectorAll<SVGElement>('[role="checkbox"]')[next]?.focus()
    } else return
    event.preventDefault()
  }

  return (
    <g ref={group} onKeyDown={onKeyDown} onPointerLeave={() => onRest?.(null)}>
      {pressable.map(({ shape, element, points }, index) => (
        <g key={element.guid}>
        <path
          d={pathOf(points, shape.closed)}
          role="checkbox"
          aria-checked={element.ticked}
          aria-label={element.name}
          tabIndex={index === current ? 0 : -1}
          data-attr="cad-plan-element"
          className="peer cursor-pointer outline-hidden!"
          fill="transparent"
          stroke="transparent"
          strokeWidth={shape.type === 'Zone' ? 0 : THUMB}
          pointerEvents="all"
          onClick={(event) => {
            const byPointer = event.detail > 0
            const pressed = byPointer ? nearestTo(event, index) : index
            setStop(pressed)
            onToggle(pressable[pressed].element.guid)
          }}
          onFocus={() => onRest?.(element.guid)}
          onBlur={() => onRest?.(null)}
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse')
              onRest?.(pressable[nearestTo(event, index)].element.guid)
          }}
        />
        <path
          d={pathOf(points, shape.closed)}
          className="stroke-ring opacity-0 peer-focus-visible:opacity-100"
          fill="none"
          strokeWidth="3"
          pointerEvents="none"
          aria-hidden
        />
        </g>
      ))}
    </g>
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

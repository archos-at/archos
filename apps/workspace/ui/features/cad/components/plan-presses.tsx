import { memo, useMemo, useRef, useState, type JSX, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { cn } from '@/lib/utils'
import { sameElement } from '../lib/plan-labels'
import { aroundTheStory, boxOf, distanceTo, pathOf, type PlanShape, type Point } from '../lib/plan-shapes'

const THUMB = 26

export interface PlanElement {
  guid: string
  name: string
  ticked: boolean
}

export interface Tick {
  guid: string
  at: Point
  known: boolean
  room: boolean
}

const TICK_RADIUS = 6.5
const APART = TICK_RADIUS * 2 + 3

/** Ticks that would lie on one another: the earlier one stays, and what was not confirmed always does. */
export function crowdedOut(ticks: readonly Tick[]): ReadonlySet<Tick> {
  const shown = ticks.filter(({ known }) => !known)
  const crowded = new Set<Tick>()
  for (const tick of ticks.filter(({ known }) => known)) {
    const isFree = shown.every(({ at: [x, y] }) => Math.hypot(x - tick.at[0], y - tick.at[1]) >= APART)
    if (isFree) shown.push(tick)
    else crowded.add(tick)
  }
  return crowded
}

export const ticksOf = (
  shapes: readonly PlanShape[],
  confirmed: ReadonlySet<string>,
  outlineOf: (shape: PlanShape) => readonly Point[]
): Tick[] =>
  shapes.map((shape) => {
    const guid = sameElement(shape.guid ?? '')
    const box = boxOf(outlineOf(shape))
    const below = shape.type === 'Zone' ? 16 : 0
    return {
      guid,
      at: [(box.left + box.right) / 2, (box.bottom + box.top) / 2 + below],
      known: confirmed.has(guid),
      room: shape.type === 'Zone',
    }
  })

export function Ticks({ ticks }: { ticks: readonly Tick[] }): JSX.Element {
  const crowded = crowdedOut(ticks)
  return (
    <>
      {ticks.map((tick) => {
        const { guid, at: [x, y], known } = tick
        return (
        <g
          key={guid}
          transform={`translate(${x} ${y})`}
          className={cn('duration-quick transition-opacity ease-out motion-reduce:transition-none', known ? 'text-success' : 'text-warning', crowded.has(tick) && 'opacity-0')}
          data-testid={known ? 'cad-plan-tick' : 'cad-plan-unconfirmed'}
        >
          <circle
            r={TICK_RADIUS}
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
        )
      })}
    </>
  )
}

export function Pointed({
  shapes,
  outlineOf,
  pointed,
}: {
  shapes: readonly PlanShape[]
  outlineOf: (shape: PlanShape) => readonly Point[]
  pointed: ReadonlySet<string>
}): JSX.Element | null {
  if (pointed.size === 0) return null
  return (
    <>
      {shapes.map((shape, index) =>
        shape.guid && pointed.has(sameElement(shape.guid)) ? (
          <path
            key={index}
            d={pathOf(outlineOf(shape), shape.closed)}
            className="stroke-foreground"
            fill="none"
            strokeWidth="2.5"
            strokeLinejoin="round"
            pointerEvents="none"
            data-testid="cad-plan-pointed"
          />
        ) : null
      )}
    </>
  )
}

export const Presses = memo(function Presses({
  shapes,
  outlineOf,
  depthOf,
  elements,
  onToggle,
  onRest,
}: {
  shapes: readonly PlanShape[]
  outlineOf: (shape: PlanShape) => readonly Point[]
  /** Of two elements under the pointer, the one with the greater number lies in front. */
  depthOf?: (shape: PlanShape) => number
  elements: ReadonlyMap<string, PlanElement>
  onToggle: (guid: string) => void
  onRest?: (guid: string | null) => void
}): JSX.Element {
  const pressable = useMemo(
    () =>
      aroundTheStory(
        shapes.flatMap((shape) => {
          const element = shape.guid ? elements.get(sameElement(shape.guid)) : undefined
          return element ? [{ shape, element, points: outlineOf(shape), depth: depthOf?.(shape) ?? 0 }] : []
        })
      ),
    [depthOf, elements, outlineOf, shapes]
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
    pressable.forEach(({ points, depth }, index) => {
      const other = distanceTo(points, at)
      if (other < distance || (other === distance && depth > pressable[best].depth))
        [best, distance] = [index, other]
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
})

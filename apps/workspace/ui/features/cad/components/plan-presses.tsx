import { memo, useMemo, useRef, useState, type JSX, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { sameElement } from '../lib/plan-labels'
import { aroundTheStory, boxOf, distanceTo, pathOf, type PlanShape, type Point } from '../lib/plan-shapes'

const THUMB = 26

export interface PlanElement {
  guid: string
  name: string
  ticked: boolean
}

export interface Ring {
  guid: string
  at: Point
}

const RING_RADIUS = 6.5
const BELOW_ITS_NAME = 16

/** Where the picture rings what did not go as agreed. What did is told by its colour. */
export const ringsOf = (
  shapes: readonly PlanShape[],
  confirmed: ReadonlySet<string>,
  outlineOf: (shape: PlanShape) => readonly Point[]
): Ring[] =>
  shapes.flatMap((shape) => {
    const guid = sameElement(shape.guid ?? '')
    if (confirmed.has(guid)) return []
    const box = boxOf(outlineOf(shape))
    return { guid, at: [(box.left + box.right) / 2, (box.bottom + box.top) / 2 + (shape.type === 'Zone' ? BELOW_ITS_NAME : 0)] }
  })

export function Rings({ rings }: { rings: readonly Ring[] }): JSX.Element {
  return (
    <>
      {rings.map(({ guid, at: [x, y] }) => (
        <circle
          key={guid}
          cx={x}
          cy={y}
          r={RING_RADIUS}
          className="text-warning fill-background"
          stroke="currentColor"
          strokeWidth="1.5"
          data-testid="cad-plan-unconfirmed"
        />
      ))}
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

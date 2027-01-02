'use client'

import { useCallback, useDeferredValue, useMemo, useRef, type JSX, type PointerEvent } from 'react'
import { RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import type { Glide } from '../hooks/use-glide'
import { frameOf, joinCorners, pathOf, viewBoxIn, type PlanShape, type Point } from '../lib/plan-shapes'
import { FADE, INK, isHollow, type PlanTone } from '../lib/plan-tones'
import {
  backToFront,
  blockOf,
  blocksOf,
  cameraAt,
  cameraBetween,
  carries,
  facesOf,
  hiddenOnes,
  isCeiling,
  isOpening,
  isUpright,
  outlineIn,
  planCamera,
  stageOf,
  type Block,
  type Camera,
  type Face,
} from '../lib/space'
import { Pointed, Presses, Rings, ringsOf } from './plan-presses'
import { elementsOf, NO_ROOM, type StoryPlanProps } from './story-plan'

const TURN_PER_PIXEL = 0.009
const IS_DRAG = 5

export interface StorySpaceProps extends StoryPlanProps {
  yaw: Glide
  /** 0 is the plan, 1 the story in space. */
  risen: number
  still?: boolean
}

/** The story in space on the storeys below it: pale as glass, only what the change reaches is solid. */
export function StorySpace({
  plan,
  label,
  toneOf,
  confirmed,
  pointed,
  elements,
  onToggle,
  onRest,
  yaw,
  risen,
  still = false,
  room = NO_ROOM,
  framedBy = plan.shapes,
  children,
}: StorySpaceProps): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const stage = useMemo(() => stageOf(plan), [plan])
  const shapes = useMemo(
    () =>
      joinCorners(plan.shapes).filter(
        (one) => one.role !== 'context' || one.type !== 'Slab' || (!isCeiling(one) && carries(one, stage))
      ),
    [plan.shapes, stage]
  )
  const flat = useMemo(() => frameOf(framedBy), [framedBy])
  const first = useRef(yaw.value)
  const tall = useMemo(() => cameraAt(stage, first.current).height, [stage])
  const camera = useMemo(() => {
    const risenTo = cameraAt(stage, yaw.value, 1, tall).camera
    return flat && risen < 1 ? cameraBetween(planCamera(stage, flat, yaw.value), risenTo, risen) : risenTo
  }, [flat, risen, stage, tall, yaw.value])
  const page = flat ? flat.height + (tall - flat.height) * risen : tall
  const outlineOf = useCallback((shape: PlanShape) => outlineIn(shape, camera), [camera])
  const solids = useSolids(shapes, toneOf, camera)
  const hidden = useMemo(() => hiddenOnes(solids.map((one) => ({ ...one, pale: one.tone === 'unlike' })), camera), [camera, solids])
  const { ref, turned, ...turning } = useTurning(yaw)
  const settled = useDeferredValue(useMemo(() => ({ camera, solids }), [camera, solids]))
  const pressedAt = useCallback((shape: PlanShape) => outlineIn(shape, settled.camera), [settled])
  const depthOf = useCallback(
    (shape: PlanShape) => settled.solids.findLastIndex((one) => one.shape === shape),
    [settled]
  )
  const press = useCallback(
    (guid: string) => {
      if (!turned.current) onToggle?.(guid)
    },
    [onToggle, turned]
  )
  if (!flat) return null
  const rings = confirmed ? ringsOf(elementsOf(shapes, toneOf), confirmed, outlineOf) : []
  const rooms = shapes.filter((shape) => shape.type === 'Zone' && toneOf(shape) !== null)
  return (
    <div className="mx-auto w-full max-w-[26rem]">
      <div className="relative">
      <svg
        ref={ref}
        viewBox={viewBoxIn(room.flat + (room.tall - room.flat) * risen, flat.width, page)}
        className={cn('block h-auto w-full overflow-visible select-none max-sm:[@media(height<=42rem)]:max-h-[26dvh]', !still && 'cursor-grab touch-pan-y active:cursor-grabbing')}
        role="group"
        aria-label={label}
        data-testid="cad-story-space"
        data-card-look="space"
        {...(still ? {} : turning)}
      >
        <g aria-hidden>
          <Glass shapes={shapes} below={plan.below} toneOf={toneOf} camera={camera} risen={risen} />
          {rooms.map((shape) => {
            const tone = toneOf(shape)
            return (
              <path
                key={shape.guid}
                d={pathOf(outlineOf(shape), true)}
                data-tone={tone ?? undefined}
                className={cn(FADE, tone && INK[tone])}
                style={{ color: shape.color }}
                fill="currentColor"
                fillOpacity={tone === 'stays' ? 0.07 : isHollow(tone) ? 0.12 : 0.5}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray={tone === 'stays' ? '4 3' : undefined}
              />
            )
          })}
          {solids.map(({ shape, block, tone }, index) =>
            isHollow(tone) ? (
              <Hollow key={index} faces={facesOf(block, camera)} tone={tone} guid={shape.guid} />
            ) : (
              <Solid key={index} faces={facesOf(block, camera)} tone={tone} shape={shape} />
            )
          )}
          <path
            d={drawnBy(hidden.flatMap(({ block }) => facesOf(block, camera)).filter(({ towards }) => towards))}
            className="text-background"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeDasharray="4 2.5"
            strokeLinejoin="round"
            data-testid="cad-hidden-ones"
          />
          <Rings rings={rings} />
          {pointed && <Pointed shapes={shapes} outlineOf={outlineOf} pointed={pointed} />}
        </g>
        {elements && onToggle && risen === 1 && (
          <Presses
            shapes={shapes}
            outlineOf={pressedAt}
            depthOf={depthOf}
            elements={elements}
            onToggle={press}
            onRest={onRest}
          />
        )}
      </svg>
      {!still && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-0 bottom-0 size-8"
          aria-label={t('plan.turn')}
          title={t('plan.turn')}
          onClick={() => yaw.to(yaw.value + Math.PI / 2)}
          data-attr="cad-plan-turn"
        >
          <RotateCw aria-hidden />
        </Button>
      )}
      </div>
      {!still && (
        <div className="text-meta text-muted-foreground mt-1 flex flex-wrap items-center justify-center gap-x-[16px] empty:hidden">
          {children}
        </div>
      )}
    </div>
  )
}

interface SolidBlock {
  shape: PlanShape
  tone: PlanTone
  block: Block
}

function useSolids(
  shapes: readonly PlanShape[],
  toneOf: (shape: PlanShape) => PlanTone | null,
  camera: Camera
): SolidBlock[] {
  const { blocks, openings } = useMemo(() => {
    const free = shapes.filter((shape) => isOpening(shape) && shape.height !== undefined)
    return { blocks: new Map<PlanShape, Block[]>(), openings: free }
  }, [shapes])
  const standing = useMemo(() => shapes.flatMap((shape): SolidBlock[] => {
    const tone = shape.type === 'Zone' ? null : toneOf(shape)
    if (tone === null) return []
    if (isHollow(tone)) return [{ shape, tone, block: blockOf(shape) }]
    const cut = blocks.get(shape) ?? blocksOf(shape, openings)
    blocks.set(shape, cut)
    return cut.map((block) => ({ shape, tone, block }))
  }), [blocks, openings, shapes, toneOf])
  return useMemo(() => backToFront(standing, camera), [camera, standing])
}

/** Turns the story while a finger or the mouse draws sideways; a short press stays a press. */
function useTurning(yaw: Glide): {
  ref: (svg: SVGSVGElement | null) => void
  turned: { readonly current: boolean }
  onPointerDown: (event: PointerEvent) => void
  onPointerMove: (event: PointerEvent) => void
  onPointerUp: () => void
  onPointerCancel: () => void
} {
  const from = useRef<{ x: number; yaw: number } | null>(null)
  const drawn = useRef(false)
  const svg = useRef<SVGSVGElement | null>(null)
  const end = (): void => {
    from.current = null
  }
  return {
    ref: (element) => {
      svg.current = element
    },
    turned: drawn,
    onPointerDown: (event) => {
      if (event.button !== 0) return
      from.current = { x: event.clientX, yaw: yaw.value }
      drawn.current = false
    },
    onPointerMove: (event) => {
      if (!from.current) return
      if (event.buttons === 0) return end()
      const moved = event.clientX - from.current.x
      if (!drawn.current && Math.abs(moved) < IS_DRAG) return
      if (!drawn.current) svg.current?.setPointerCapture?.(event.pointerId)
      drawn.current = true
      yaw.jump(from.current.yaw - moved * TURN_PER_PIXEL)
    },
    onPointerUp: end,
    onPointerCancel: end,
  }
}

const drawnBy = (faces: readonly { points: readonly Point[] }[]): string =>
  faces.map(({ points }) => pathOf(points, true)).join('')

function Glass({
  shapes,
  below = [],
  toneOf,
  camera,
  risen,
}: {
  shapes: readonly PlanShape[]
  below: StorySpaceProps['plan']['below']
  toneOf: (shape: PlanShape) => PlanTone | null
  camera: Camera
  risen: number
}): JSX.Element {
  const { pale, openings, floors } = useMemo(() => {
    const blocks = (kept: (shape: PlanShape) => boolean): Block[] => shapes.filter(kept).map(blockOf)
    return {
      pale: shapes.filter((shape) => isUpright(shape) && !isOpening(shape)),
      openings: shapes.filter((shape) => isUpright(shape) && isOpening(shape)),
      floors: blocks((shape) => shape.type === 'Slab' && shape.role === 'context'),
    }
  }, [shapes])
  const quiet = (kept: readonly PlanShape[]): Face[] =>
    kept.filter((shape) => toneOf(shape) === null).flatMap((shape) => facesOf(blockOf(shape), camera))
  const walls = quiet(pale)
  const frames = quiet(openings).filter(({ towards }) => towards)
  const near = walls.filter(({ towards }) => towards)
  const far = walls.filter(({ towards }) => !towards)
  const storeys = below.map(({ base, height, outlines }) =>
    outlines.flatMap((footprint) =>
      facesOf(blockOf({ guid: null, type: 'Slab', points: footprint, closed: true, role: 'context', base, height }), camera)
        .filter(({ towards }) => towards)
    )
  )
  const ground = floors.flatMap((block) => facesOf(block, camera)).filter(({ towards }) => towards)
  return (
    <g className="text-muted-foreground" stroke="currentColor" strokeLinejoin="round" fill="currentColor">
      <g opacity={risen}>
        {storeys.map((faces, index) => (
          <path key={index} d={drawnBy(faces)} fillOpacity="0.045" strokeOpacity="0.22" strokeWidth="0.75" />
        ))}
      </g>
      <path d={drawnBy(ground)} fillOpacity="0.07" strokeOpacity="0.12" strokeWidth="0.5" />
      <path d={drawnBy(far)} fillOpacity="0.05" strokeOpacity="0.14" strokeWidth="0.5" />
      <path d={drawnBy(near)} fillOpacity="0.09" strokeOpacity="0.34" strokeWidth="0.6" />
      <path d={drawnBy(frames)} fillOpacity="0" strokeOpacity="0.42" strokeWidth="0.6" />
    </g>
  )
}

function Solid({ faces, tone, shape }: { faces: readonly Face[]; tone: PlanTone; shape: PlanShape }): JSX.Element {
  const seen = faces.filter(({ towards }) => towards)
  return (
    <g className={cn(FADE, INK[tone])} style={{ color: shape.color }} data-tone={tone} data-guid={shape.guid ?? undefined}>
      <path d={drawnBy(seen)} fill="currentColor" stroke="currentColor" strokeWidth="0.5" strokeLinejoin="round" />
      {seen.map(({ points, shade }, index) =>
        shade > 0 ? <path key={index} d={pathOf(points, true)} fill="black" fillOpacity={(shade * 0.42).toFixed(2)} /> : null
      )}
    </g>
  )
}

function Hollow({ faces, tone, guid }: { faces: readonly Face[]; tone: PlanTone; guid: string | null }): JSX.Element {
  return (
    <path
      d={drawnBy(faces.filter(({ towards }) => towards))}
      className={cn('fill-background [fill-opacity:0.72] dark:fill-foreground dark:[fill-opacity:0.2]', FADE, INK[tone])}
      stroke="currentColor"
      strokeWidth={tone === 'stays' ? 1 : 1.4}
      strokeDasharray={tone === 'stays' ? '3 2.5' : undefined}
      strokeLinejoin="round"
      data-tone={tone}
      data-guid={guid ?? undefined}
    />
  )
}

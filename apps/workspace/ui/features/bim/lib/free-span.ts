import type { WorldBox } from '@/lib/annotations/view-frame'

import type { Vec3 } from './viewpoint'

export interface FreeSpan {
  from: number
  to: number
}

export interface Cover {
  side: 'left' | 'right'
  left: number
  right: number
}

type Preset = 'top' | 'front' | 'back' | 'left' | 'right'

const WHOLE: FreeSpan = { from: 0, to: 1 }
const GAP_PX = 8
const NARROWEST = 0.35
export const RENDERER_ZOOM_EXTENT_PADDING = 1.5
const DRAWING_PADDING = 1.2

export interface ScreenRight {
  axis: 'x' | 'z'
  sign: 1 | -1
}

const SCREEN_RIGHT: Record<Preset, ScreenRight> = {
  top: { axis: 'x', sign: 1 },
  front: { axis: 'x', sign: 1 },
  back: { axis: 'x', sign: -1 },
  right: { axis: 'z', sign: -1 },
  left: { axis: 'z', sign: 1 },
}

/** The part of the stage's width, as fractions 0..1, that no rail or panel covers; the whole width when too little is left. */
export function freeSpanOf(
  stage: { left: number; width: number },
  covers: readonly Cover[]
): FreeSpan {
  if (stage.width <= 0) return WHOLE
  let from = 0
  let to = 1
  for (const cover of covers) {
    if (cover.side === 'left')
      from = Math.max(from, (cover.right + GAP_PX - stage.left) / stage.width)
    else to = Math.min(to, (cover.left - GAP_PX - stage.left) / stage.width)
  }
  from = Math.max(0, from)
  to = Math.min(1, to)
  return to - from < NARROWEST ? WHOLE : { from, to }
}

export function presetScreenRight(preset: Preset): ScreenRight {
  return SCREEN_RIGHT[preset]
}

/** The horizontal world axis nearest to screen right for a camera at `position` looking at `target`. */
export function screenRightOf(position: Vec3, target: Vec3, up: Vec3): ScreenRight {
  const forward = { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z }
  const right = { x: forward.y * up.z - forward.z * up.y, z: forward.x * up.y - forward.y * up.x }
  if (Math.abs(right.x) >= Math.abs(right.z)) return { axis: 'x', sign: right.x >= 0 ? 1 : -1 }
  return { axis: 'z', sign: right.z >= 0 ? 1 : -1 }
}

/** What to fit so the box lands in the free span: widened toward the covers in a parallel view; in perspective, fitted to the span's aspect and lens-shifted to its centre. */
export function fitInFreeSpan(
  box: WorldBox,
  span: FreeSpan,
  across: ScreenRight | null,
  padding = RENDERER_ZOOM_EXTENT_PADDING
): { box: WorldBox; lensShiftX: number; aspectShare: number } {
  const share = span.to - span.from
  if (share >= 0.999) return { box, lensShiftX: 0, aspectShare: 1 }
  if (across === null) return { box, lensShiftX: span.from + span.to - 1, aspectShare: share }
  const { axis, sign } = across
  const width = box.max[axis] - box.min[axis]
  const centre = (span.from + span.to) / 2
  const startInFit = Math.min(1 - share, Math.max(0, 0.5 + (centre - 0.5) * padding - share / 2))
  const towardLeft = (width * startInFit) / share
  const towardRight = (width * (1 - startInFit - share)) / share
  const min = { ...box.min }
  const max = { ...box.max }
  min[axis] -= sign > 0 ? towardLeft : towardRight
  max[axis] += sign > 0 ? towardRight : towardLeft
  return { box: { min, max }, lensShiftX: 0, aspectShare: 1 }
}

export function snugForDrawing(box: WorldBox): WorldBox {
  const keep = DRAWING_PADDING / RENDERER_ZOOM_EXTENT_PADDING
  const toward = (min: number, max: number) => {
    const centre = (min + max) / 2
    return [centre - ((max - min) / 2) * keep, centre + ((max - min) / 2) * keep] as const
  }
  const [minX, maxX] = toward(box.min.x, box.max.x)
  const [minY, maxY] = toward(box.min.y, box.max.y)
  const [minZ, maxZ] = toward(box.min.z, box.max.z)
  return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } }
}

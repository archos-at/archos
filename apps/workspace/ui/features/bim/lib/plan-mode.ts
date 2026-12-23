import { storeyKey } from './model-index'
import type { StageLevel } from './stage-model'
import { FLOOR_PLAN_CUT_ABOVE_FLOOR_M, type BimSection, type BimViewerCameraState } from './viewer-camera'

export type ModelMode = 'plan' | 'model'

export function modeOf(camera: BimViewerCameraState): ModelMode {
  return camera.view === 'top' && camera.section !== null ? 'plan' : 'model'
}

const GROUND_TOLERANCE_M = 0.5

/** The storey a plan opens on: the highest whose floor is at or just above ±0, else the lowest. */
export function groundLevel(levels: readonly StageLevel[]): string | null {
  const placed = levels.filter((level) => level.elevation !== null)
  const atOrBelow = placed.filter((level) => (level.elevation ?? 0) <= GROUND_TOLERANCE_M)
  const pick = atOrBelow[0] ?? placed.at(-1) ?? levels.at(-1)
  return pick?.name ?? null
}

export function levelNamed(levels: readonly StageLevel[], name: string | null): StageLevel | null {
  if (name === null) return null
  return levels.find((level) => storeyKey(level.name) === storeyKey(name)) ?? null
}

export function round2(metres: number): number {
  return Math.round(metres * 100) / 100
}

export function heightAboveFloor(section: BimSection | null, floorMetres: number | null): number | null {
  if (!section || section.axis || floorMetres === null) return null
  return round2(section.atMetres - floorMetres)
}

export function cutOverFloor(floorMetres: number, aboveFloor: number = FLOOR_PLAN_CUT_ABOVE_FLOOR_M): number {
  return round2(floorMetres + aboveFloor)
}

export function planCamera(atMetres: number): BimViewerCameraState {
  return { view: 'top', orthographic: true, section: { atMetres, flipped: false } }
}

export function modelCamera(camera: BimViewerCameraState): BimViewerCameraState {
  return { view: 'iso', orthographic: false, section: camera.section }
}

export interface StoreyView {
  storey: string | null
  camera: BimViewerCameraState
}

export function openingPlan(levels: readonly StageLevel[], floorOf: (storey: string | null) => number | null): StoreyView | null {
  const storey = groundLevel(levels)
  const floor = floorOf(storey)
  return storey === null || floor === null ? null : { storey, camera: planCamera(cutOverFloor(floor)) }
}

/** Every storey is seen whole: a cut through a height would leave out what the reader just asked for. */
export function everyStorey(camera: BimViewerCameraState): BimViewerCameraState {
  if (modeOf(camera) === 'plan') return { ...modelCamera(camera), section: null }
  return camera.section && !camera.section.axis ? { ...camera, section: null } : camera
}

/** 3D from the plan a model opens on is the whole house; from a storey or a cut the reader chose it is that one. */
export function modelBehind(plan: StoreyView, opening: StoreyView | null): StoreyView {
  const asOpened = plan.storey === opening?.storey && plan.camera.section?.atMetres === opening?.camera.section?.atMetres
  return asOpened ? { storey: null, camera: everyStorey(plan.camera) } : { ...plan, camera: modelCamera(plan.camera) }
}

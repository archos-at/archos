import type { BimCameraView, BimSection } from './viewer-camera'
import type { Vec3 } from './viewpoint'

export type CutAxis = 'x' | 'y' | 'z'

export interface Extent {
  minMetres: number
  maxMetres: number
}

export interface ModelBox {
  min: Vec3
  max: Vec3
}

const RENDERER_AXIS = { x: 'side', y: 'down', z: 'front' } as const

export function axisOf(section: Pick<BimSection, 'axis'>): CutAxis {
  return section.axis ?? 'y'
}

export function rendererAxis(axis: CutAxis): 'down' | 'front' | 'side' {
  return RENDERER_AXIS[axis]
}

export function normalOf(axis: CutAxis): [number, number, number] {
  return [axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0]
}

export function extentOf(box: ModelBox | null | undefined, axis: CutAxis): Extent | null {
  if (!box) return null
  const minMetres = box.min[axis]
  const maxMetres = box.max[axis]
  return Number.isFinite(minMetres) && Number.isFinite(maxMetres) ? { minMetres, maxMetres } : null
}

/** The building section an elevation looks at: the plane faces the camera and hides the half in front of it. */
export function sectionFacing(view: BimCameraView, box: ModelBox | null | undefined): BimSection | null {
  const facing = { south: ['z', false], north: ['z', true], east: ['x', false], west: ['x', true] } as const
  if (!(view in facing)) return null
  const [axis, flipped] = facing[view as keyof typeof facing]
  const extent = extentOf(box, axis)
  const atMetres = extent ? (extent.minMetres + extent.maxMetres) / 2 : 0
  return { atMetres: Math.round(atMetres * 100) / 100, flipped, axis }
}

/** How far behind the model's near face a vertical cut stands, the near face being on the hidden side. */
export function depthOf(section: BimSection, extent: Extent): number {
  return section.flipped ? section.atMetres - extent.minMetres : extent.maxMetres - section.atMetres
}

export function atDepth(depth: number, section: BimSection, extent: Extent): number {
  return section.flipped ? extent.minMetres + depth : extent.maxMetres - depth
}

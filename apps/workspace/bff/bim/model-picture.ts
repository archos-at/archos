import { wallAngleOf, sceneOf, TONE, type Scene, type Vector } from './model-picture-scene'
import { cameraOn, drawInto, faceOf, isPaned, seenBy, sightThrough, surfaceOf, toneIn, type Camera, type Surface } from './model-picture-raster'
import { lit } from './model-picture-light'
import type { ShapePart } from './model-shape-wire'

export interface Picture {
  width: number
  height: number
  /** Straight alpha: what the picture lies on shows through around the building. */
  rgba: Uint8ClampedArray
}

const OVERSAMPLED = 2
const OFF_THE_FACADE = (33 * Math.PI) / 180
const SUN_HEIGHT = (44 * Math.PI) / 180
const SUN_ASIDE = (62 * Math.PI) / 180
const SCOUT = { width: 192, height: 108 }
const OPENING_COUNTS: Partial<Record<number, number>> = { [TONE.nothing]: 0, [TONE.pane]: 1, [TONE.door]: 1.5, [TONE.frame]: 0.6 }
const BARE_COUNTS = 0.12

function azimuthShowingMostOpenings(scene: Scene): number {
  const along = wallAngleOf(scene)
  const corners = [0, 1, 2, 3].flatMap((side) => [OFF_THE_FACADE, -OFF_THE_FACADE].map((aside) => along + (side * Math.PI) / 2 + aside))
  const scored = corners.map((azimuth) => {
    const camera = cameraOn(scene.box, azimuth, SCOUT.width, SCOUT.height)
    const solid = surfaceOf(SCOUT.width, SCOUT.height)
    const glass = surfaceOf(SCOUT.width, SCOUT.height)
    drawInto(solid, glass, scene, seenBy(camera), camera, 1)
    const score = solid.face.reduce((sum, face, pixel) => sum + (isPaned(glass, solid, pixel) ? 1 : (OPENING_COUNTS[toneIn(face)] ?? BARE_COUNTS)), 0)
    return { azimuth, score }
  })
  return scored.reduce((best, one) => (one.score > best.score ? one : best)).azimuth
}

function layGround(solid: Surface, camera: Camera, level: number): void {
  const up = faceOf(TONE.ground, 0, 1, 0)
  for (let y = 0, pixel = 0; y < solid.height; y += 1) {
    for (let x = 0; x < solid.width; x += 1, pixel += 1) {
      const near = sightThrough(camera, x, y)[1] / (level - camera.eye[1])
      if (near <= solid.near[pixel]!) continue
      solid.near[pixel] = near
      solid.face[pixel] = up
    }
  }
}

/** The building as an architect's white model, seen from above its most open corner, at twice the size asked for; null when there is nothing to draw. */
export function drawModel(parts: readonly ShapePart[], size: { width: number; height: number }): Picture | null {
  const scene = sceneOf(parts)
  if (!scene) return null
  const azimuth = azimuthShowingMostOpenings(scene)
  const width = size.width * OVERSAMPLED
  const height = size.height * OVERSAMPLED
  const camera = cameraOn(scene.box, azimuth, width, height)
  const solid = surfaceOf(width, height)
  const glass = surfaceOf(width, height)
  drawInto(solid, glass, scene, seenBy(camera), camera)
  if (!scene.hasTerrain) layGround(solid, camera, scene.box[1])
  const flat = Math.cos(SUN_HEIGHT)
  const sun: Vector = [Math.cos(azimuth + SUN_ASIDE) * flat, Math.sin(SUN_HEIGHT), Math.sin(azimuth + SUN_ASIDE) * flat]
  return { width, height, rgba: lit(scene, solid, glass, camera, sun) }
}

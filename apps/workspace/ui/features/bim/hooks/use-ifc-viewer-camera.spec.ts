import { describe, expect, it, spyOn } from 'bun:test'
import { Camera } from '@ifc-lite/renderer'
import { standOnPreset } from './use-ifc-viewer-camera'

const BOX = { min: { x: -10, y: -3, z: -4 }, max: { x: 14, y: 9, z: 8 } }

function parallelCamera(): Camera {
  const camera = new Camera()
  camera.setAspect(1.6)
  camera.setProjectionMode('orthographic')
  return camera
}

const stands = (camera: Camera): number[] => {
  const points = [camera.getPosition(), camera.getTarget(), camera.getUp()]
  return [...points.flatMap(({ x, y, z }) => [x, y, z]), camera.getOrthoSize()].map((value) => Math.round(value * 1000) / 1000 + 0)
}

describe('standOnPreset', () => {
  it.each(['top', 'front', 'back', 'left', 'right'] as const)('stands at once where the %s preset would arrive', (preset) => {
    const travelled = parallelCamera()
    travelled.setPresetView(preset, BOX)
    const later = spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000)
    travelled.update(0.016)
    later.mockRestore()

    const stood = parallelCamera()
    standOnPreset(stood, preset, BOX)

    expect(stands(stood)).toEqual(stands(travelled))
  })
})

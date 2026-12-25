// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { type CameraPose, screenAxes } from './camera-frame'
import { placeCubeFaces } from './view-cube'

const origin = { x: 0, y: 0, z: 0 }
const yUp = { x: 0, y: 1, z: 0 }
const visibleFaces = (pose: CameraPose) =>
  placeCubeFaces(pose, 56)
    ?.filter((face) => face.visible)
    .map((face) => face.face)
    .sort()

describe('placeCubeFaces', () => {
  it('shows only the south face to a camera standing south of the model', () => {
    expect(visibleFaces({ position: { x: 0, y: 0, z: 10 }, target: origin, up: yUp })).toEqual(['south'])
  })

  it('shows the top with north up to a camera looking straight down with north up on screen', () => {
    const pose = { position: { x: 0, y: 10, z: 0 }, target: origin, up: { x: 0, y: 0, z: -1 } }
    expect(visibleFaces(pose)).toEqual(['top'])
    const top = placeCubeFaces(pose, 56)?.find((face) => face.face === 'top')
    expect(top?.transform).toBe('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,28,1)')
  })

  it('shows top, south and east from the south-east, above the model', () => {
    expect(visibleFaces({ position: { x: 5, y: 5, z: 5 }, target: origin, up: yUp })).toEqual(['east', 'south', 'top'])
  })

  it('never mirrors the lettering of a face the camera sees', () => {
    for (let azimuth = 0; azimuth < 360; azimuth += 15) {
      for (const elevation of [-60, -20, 10, 45, 80]) {
        const a = (azimuth * Math.PI) / 180
        const e = (elevation * Math.PI) / 180
        const position = { x: Math.cos(e) * Math.sin(a), y: Math.sin(e), z: Math.cos(e) * Math.cos(a) }
        for (const face of placeCubeFaces({ position, target: origin, up: yUp }, 56) ?? []) {
          if (!face.visible) continue
          const [ax, ay, , , bx, by] = face.transform.slice(9, -1).split(',').map(Number)
          expect(ax * by - ay * bx, `${face.face} at ${azimuth}/${elevation}`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('draws nothing for a camera without a direction', () => {
    expect(placeCubeFaces({ position: origin, target: origin, up: yUp }, 56)).toBeNull()
    expect(screenAxes({ position: { x: 0, y: 5, z: 0 }, target: origin, up: yUp })).toBeNull()
  })
})

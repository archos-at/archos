// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { cameraSchema } from './viewpoint-wire'
import { FRAME_FIELD_OF_VIEW_DEGREES, frameBox, showsBox, unionBox } from './view-frame'

const NORTH_WALL = { min: { x: -4, y: 2.7, z: 0 }, max: { x: 4, y: 3, z: 3 } }

describe('framing a box', () => {
  it('looks at the box in perspective from the south-west and above, with every corner on screen', () => {
    const camera = frameBox(NORTH_WALL)

    expect(cameraSchema.safeParse(camera).success).toBe(true)
    expect(camera).toMatchObject({ type: 'perspective', fieldOfView: FRAME_FIELD_OF_VIEW_DEGREES })
    expect(camera.position.x).toBeLessThan(-4)
    expect(camera.position.y).toBeLessThan(2.7)
    expect(camera.position.z).toBeGreaterThan(3)
    expect(camera.up.z).toBeGreaterThan(0)
    expect(showsBox(camera, NORTH_WALL)).toBe(true)
  })

  it('frames the union of the boxes there are, and nothing when there are none', () => {
    expect(unionBox([null, undefined])).toBeNull()
    const box = unionBox([NORTH_WALL, null, { min: { x: 0, y: -3, z: 0 }, max: { x: 1, y: 0, z: 6 } }])

    expect(box).toEqual({ min: { x: -4, y: -3, z: 0 }, max: { x: 4, y: 3, z: 6 } })
    expect(showsBox(frameBox(box!), box!)).toBe(true)
  })
})

// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { viewpointInputSchema } from '@/lib/annotations/viewpoint-wire'
import type { CapturedViewpoint } from './viewpoint'
import { finalizeCapture, firstRestoredSelection, snapshotPlace } from './viewpoint-bridge'

const A = '0AAAAAAAAAAAAAAAAAAAA1'
const B = '0AAAAAAAAAAAAAAAAAAAA2'
const MIDDLE = { x: 0.5, y: 0.5 }

function captured(truncated: CapturedViewpoint['truncated']): CapturedViewpoint {
  return {
    camera: {
      type: 'perspective',
      position: { x: 10, y: -20, z: 5 },
      direction: { x: 0, y: 1, z: 0 },
      up: { x: 0, y: 0, z: 1 },
      fieldOfView: 50,
      aspectRatio: 1.6,
    },
    clippingPlanes: [{ location: { x: 0, y: 0, z: 1 }, direction: { x: 0, y: 0, z: 1 } }],
    components: { selection: [A], defaultVisibility: false, exceptions: [A, B], coloring: [] },
    truncated,
  }
}

describe('finalizeCapture', () => {
  it('sends exactly what the strict wire takes, the picture apart', () => {
    const picture = new Blob(['x'], { type: 'image/jpeg' })
    const capture = finalizeCapture(captured({ selection: false, exceptions: false }), {
      pin: { point: { x: 1, y: 2, z: 3 }, globalId: A },
      snapshot: picture,
      place: { x: 0.25, y: 0.75 },
      boxed: false,
    })
    expect(capture.viewpoint).not.toHaveProperty('truncated')
    expect(viewpointInputSchema.safeParse(capture.viewpoint).success).toBe(true)
    expect(capture.viewpoint.pin).toEqual({ point: { x: 1, y: 2, z: 3 }, globalId: A })
    expect(capture.snapshot).toBe(picture)
    expect(capture.place).toEqual({ x: 0.25, y: 0.75 })
    expect(capture.notices).toEqual({
      selectionCut: false,
      visibilityDropped: false,
      boxDropped: false,
      noSnapshot: false,
    })
  })

  it('leaves out a pin it does not have and says the picture is missing', () => {
    const capture = finalizeCapture(captured({ selection: false, exceptions: false }), {
      pin: null,
      snapshot: null,
      place: MIDDLE,
      boxed: false,
    })
    expect(capture.viewpoint).not.toHaveProperty('pin')
    expect(viewpointInputSchema.safeParse(capture.viewpoint).success).toBe(true)
    expect(capture.notices.noSnapshot).toBe(true)
  })

  it('shows the whole model rather than part of an isolation it could not list', () => {
    const { viewpoint, notices } = finalizeCapture(
      captured({ selection: true, exceptions: true }),
      { pin: null, snapshot: null, place: MIDDLE, boxed: false }
    )
    expect(viewpoint.components).toMatchObject({
      defaultVisibility: true,
      exceptions: [],
      selection: [A],
    })
    expect(notices).toEqual({ selectionCut: true, visibilityDropped: true, boxDropped: false, noSnapshot: true })
  })
})

describe('snapshotPlace', () => {
  it('is the pin on the picture, from the top left', () => {
    expect(snapshotPlace({ x: 200, y: 150 }, { width: 800, height: 600 })).toEqual({
      x: 0.25,
      y: 0.25,
    })
  })

  it('is the middle when the pin is off screen, behind the camera or the canvas has no size', () => {
    expect(snapshotPlace({ x: -5, y: 10 }, { width: 800, height: 600 })).toEqual(MIDDLE)
    expect(snapshotPlace(null, { width: 800, height: 600 })).toEqual(MIDDLE)
    expect(snapshotPlace({ x: 1, y: 1 }, { width: 0, height: 0 })).toEqual(MIDDLE)
  })
})

describe('firstRestoredSelection', () => {
  it('is the first selected element this model has', () => {
    expect(firstRestoredSelection([B, A], new Map([[A, 11]]))).toBe(A)
    expect(firstRestoredSelection([B], new Map([[A, 11]]))).toBeNull()
  })
})

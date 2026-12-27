// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { notifyCameraFrame, onCameraFrameOf, pixelsPerMetre } from './camera-frame'

const origin = { x: 0, y: 0, z: 0 }
const yUp = { x: 0, y: 1, z: 0 }

describe('pixelsPerMetre', () => {
  it('measures a metre sideways at the target on screen', () => {
    const pose = { position: { x: 0, y: 10, z: 0 }, target: origin, up: { x: 0, y: 0, z: -1 } }
    const project = (p: { x: number; z: number }) => ({ x: 400 + p.x * 25, y: 300 + p.z * 25 })
    expect(pixelsPerMetre(pose, project)).toBe(25)
  })

  it('cannot say for a camera without a direction or a point off screen', () => {
    expect(pixelsPerMetre({ position: origin, target: origin, up: yUp }, () => ({ x: 0, y: 0 }))).toBeNull()
    expect(pixelsPerMetre({ position: { x: 0, y: 0, z: 5 }, target: origin, up: yUp }, () => null)).toBeNull()
  })
})

describe('onCameraFrameOf', () => {
  it('hands every frame to each listener of that canvas until it unsubscribes', () => {
    const canvas = {}
    const first = vi.fn()
    const second = vi.fn()
    const stop = onCameraFrameOf(canvas, first)
    onCameraFrameOf(canvas, second)
    const pose = { position: { x: 0, y: 0, z: 1 }, target: origin, up: yUp, pixelsPerMetre: null }
    notifyCameraFrame(canvas, pose)
    stop()
    notifyCameraFrame(canvas, pose)
    notifyCameraFrame({}, pose)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(2)
  })
})

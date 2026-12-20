import { describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { notifyCameraFrame } from '../lib/camera-frame'
import { doorSwingPath, PlanDoors } from './plan-doors'

const leaf = { start: { x: 1, y: 2 }, end: { x: 1, y: 3 } }
const topDown = (point: { x: number; z: number }) => ({ x: 100 + point.x * 10, y: 100 + point.z * 10 })

const drawn = () => screen.getByTestId('model-plan-doors').querySelector('path')?.getAttribute('d')

describe('doorSwingPath', () => {
  it('lays each plan line on the cut, the plan y running along render z', () => {
    expect(doorSwingPath([leaf], 1, topDown)).toBe('M110.0 120.0L110.0 130.0')
  })
})

describe('PlanDoors', () => {
  it('draws the swings where the camera shows them, and draws them again when they change', () => {
    const canvas = document.createElement('canvas')
    const view = render(<PlanDoors canvasRef={{ current: canvas }} lines={[]} cutMetres={1} />)
    act(() => notifyCameraFrame(canvas, { position: { x: 0, y: 9, z: 0 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: -1 }, pixelsPerMetre: 10, project: topDown }))
    expect(drawn()).toBe('')
    view.rerender(<PlanDoors canvasRef={{ current: canvas }} lines={[leaf]} cutMetres={1} />)
    expect(drawn()).toBe('M110.0 120.0L110.0 130.0')
  })
})

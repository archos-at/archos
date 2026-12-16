import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { notifyCameraFrame } from '../lib/camera-frame'
import type { RendererLike } from './ifc-viewer-canvas-helpers'
import { doorSwingPath, PlanDoors } from './plan-doors'

const leaf = { start: { x: 1, y: 2 }, end: { x: 1, y: 3 } }
const drawDoorSwings = vi.fn(async () => [leaf])
vi.mock('../lib/plan-drawing', () => ({ drawDoorSwings: (...args: unknown[]) => drawDoorSwings(...(args as [])) }))

const topDown = (point: { x: number; z: number }) => ({ x: 100 + point.x * 10, y: 100 + point.z * 10 })
const renderer = {} as RendererLike

function stage(cutMetres: number | null) {
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const props = { canvasRef: { current: canvas }, rendererRef: { current: renderer }, openingsRef: { current: null }, ready: true, hidden: null, isolated: null }
  const view = render(<PlanDoors {...props} cutMetres={cutMetres} />)
  act(() => notifyCameraFrame(canvas, { position: { x: 0, y: 9, z: 0 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: -1 }, pixelsPerMetre: 10, project: topDown }))
  return { rerender: (cut: number | null) => view.rerender(<PlanDoors {...props} cutMetres={cut} />) }
}

const drawn = () => screen.getByTestId('model-plan-doors').querySelector('path')?.getAttribute('d')

describe('doorSwingPath', () => {
  it('lays each plan line on the cut, the plan y running along render z', () => {
    expect(doorSwingPath([leaf], 1, topDown)).toBe('M110.0 120.0L110.0 130.0')
  })
})

describe('PlanDoors', () => {
  it('draws the swings at the cut once it settles, where the camera shows them', async () => {
    stage(1)
    await waitFor(() => expect(drawn()).toBe('M110.0 120.0L110.0 130.0'))
    expect(drawDoorSwings).toHaveBeenLastCalledWith(renderer, 1, { hidden: null, isolated: null }, null)
  })

  it('clears the swings when the Grundriss loses its cut', async () => {
    const view = stage(1)
    await waitFor(() => expect(drawn()).toBeTruthy())
    view.rerender(null)
    expect(drawn()).toBe('')
  })
})

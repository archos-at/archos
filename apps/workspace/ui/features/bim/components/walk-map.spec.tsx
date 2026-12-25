import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Drawing2D } from '@ifc-lite/drawing-2d'
import { notifyCameraFrame } from '../lib/camera-frame'
import type { RendererLike } from './ifc-viewer-canvas-helpers'
import { WalkMap } from './walk-map'

const drawPlan = vi.fn(async () => ({
  bounds: { min: { x: 0, y: 0 }, max: { x: 18, y: 10 } },
  cutPolygons: [],
  lines: [{ line: { start: { x: 0, y: 0 }, end: { x: 18, y: 0 } }, category: 'cut', visibility: 'visible', entityId: 1 }],
}) as unknown as Drawing2D)
vi.mock('../lib/plan-drawing', () => ({ drawPlan: (...args: unknown[]) => drawPlan(...(args as [])) }))

const eye = { position: { x: 9, y: 4.6, z: 5 }, target: { x: 10, y: 4.6, z: 5 }, up: { x: 0, y: 1, z: 0 } }
const renderer = {
  getCamera: () => ({ getPosition: () => eye.position, getTarget: () => eye.target, getUp: () => eye.up }),
} as unknown as RendererLike

function stage(onStand = vi.fn(() => true)) {
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  render(<WalkMap canvasRef={{ current: canvas }} rendererRef={{ current: renderer }} openingsRef={{ current: null }} hidden={null} onStand={onStand} />)
  act(() => notifyCameraFrame(canvas, { ...eye, pixelsPerMetre: null }))
  return { canvas, onStand }
}

const walkerInTheFirstFrame = () =>
  new Promise<string | null>((resolve) => {
    const observer = new MutationObserver(() => {
      const map = screen.queryByTestId('model-walk-map')
      if (!map) return
      observer.disconnect()
      resolve(map.querySelector('g')?.getAttribute('transform') ?? null)
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })

describe('WalkMap', () => {
  it('draws the storey a metre above the feet once the glide settles, with the walker on it from the first frame', async () => {
    const walker = walkerInTheFirstFrame()
    stage()
    expect(await walker).toBe('translate(100.0 60.0) rotate(0.0)')
    expect(drawPlan).toHaveBeenLastCalledWith(renderer, expect.closeTo(4), { hidden: null }, null)
  })

  it('walks to the point clicked on the map, on the same storey', async () => {
    const { onStand } = stage()
    const map = await waitFor(() => screen.getByTestId('model-walk-map'))
    map.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 120, right: 200, bottom: 120, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.click(map, { clientX: 10, clientY: 10, detail: 1 })
    expect(onStand).toHaveBeenCalledWith(0, 0)
  })
})

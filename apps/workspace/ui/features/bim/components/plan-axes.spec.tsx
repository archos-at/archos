import { describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { notifyCameraFrame } from '../lib/camera-frame'
import type { AxisLine } from '../lib/plan-axes'
import { PlanAxes } from './plan-axes'

const axis: AxisLine = { tag: 'A', start: { x: 0, y: 0, z: 0 }, end: { x: 30, y: 0, z: 0 } }

function stage() {
  const canvas = document.createElement('canvas')
  Object.defineProperty(canvas, 'clientWidth', { value: 800 })
  Object.defineProperty(canvas, 'clientHeight', { value: 600 })
  canvas.getBoundingClientRect = () => ({ left: 0, width: 800, top: 0, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) })
  document.body.append(canvas)
  return canvas
}

const showFrame = (canvas: HTMLCanvasElement) =>
  act(() =>
    notifyCameraFrame(canvas, {
      position: { x: 0, y: 50, z: 0 },
      target: { x: 0, y: 0, z: 0 },
      up: { x: 0, y: 0, z: -1 },
      pixelsPerMetre: 40,
      project: (point) => ({ x: 400 + point.x * 40, y: 300 + point.z * 40 }),
    })
  )

const shownBubbles = () =>
  Array.from(screen.getByTestId('model-plan-grid').querySelectorAll('[data-axis-bubble]')).filter((bubble) => bubble.getAttribute('display') !== 'none')

describe('PlanAxes', () => {
  it('parks the tag of an axis running off the Grundriss at the edge', () => {
    const canvas = stage()
    render(<PlanAxes canvasRef={{ current: canvas }} axes={[axis]} />)
    showFrame(canvas)
    expect(shownBubbles()).toHaveLength(2)
  })

  it('tags only the axis end on screen in 3D, where no line leads to the edge', () => {
    const canvas = stage()
    render(<PlanAxes canvasRef={{ current: canvas }} axes={[axis]} bubblesOnly />)
    showFrame(canvas)
    expect(shownBubbles()).toHaveLength(1)
  })
})

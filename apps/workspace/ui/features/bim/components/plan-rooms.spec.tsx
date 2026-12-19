import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { notifyCameraFrame } from '../lib/camera-frame'
import type { BimViewerElement } from '../lib/model-index'
import type { RendererLike } from './ifc-viewer-canvas-helpers'
import { PlanRooms } from './plan-rooms'

const kitchen: BimViewerElement = { globalId: 'room-k', expressId: 7, ifcType: 'IfcSpace', name: 'Küche', storeyName: 'EG' }

function stage() {
  const canvas = document.createElement('canvas')
  Object.defineProperty(canvas, 'clientWidth', { value: 800 })
  document.body.append(canvas)
  const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 3, z: 5 } }
  const scene = { getEntityBoundingBox: () => box }
  const rendererRef = { current: { getScene: () => scene } as unknown as RendererLike }
  return { canvas, rendererRef }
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

describe('PlanRooms', () => {
  it('selects the room whose stamp is clicked and marks it selected', async () => {
    const user = userEvent.setup()
    const { canvas, rendererRef } = stage()
    const onSelect = vi.fn()
    const { rerender } = render(
      <PlanRooms canvasRef={{ current: canvas }} rendererRef={rendererRef} rooms={[{ globalId: 'room-k', name: 'Küche', area: '20,00 m²' }]} elements={[kitchen]} cutMetres={1.2} onSelect={onSelect} />
    )
    showFrame(canvas)
    const stamp = screen.getByRole('button', { name: /Küche/ })
    expect(stamp.hidden).toBe(false)

    await user.click(stamp)
    expect(onSelect).toHaveBeenCalledWith(kitchen)

    rerender(
      <PlanRooms canvasRef={{ current: canvas }} rendererRef={rendererRef} rooms={[{ globalId: 'room-k', name: 'Küche', area: '20,00 m²' }]} elements={[kitchen]} cutMetres={1.2} selectedId={7} onSelect={onSelect} />
    )
    expect(stamp.getAttribute('aria-pressed')).toBe('true')
  })

  it('steps a stamp clear of a door swing through the middle of its room as soon as the swings arrive, without waiting for the camera', () => {
    const { canvas, rendererRef } = stage()
    const swing = { start: { x: 1, y: 2.55 }, end: { x: 3, y: 2.55 } }
    const rooms = [{ globalId: 'room-k', name: 'Küche', area: null }]
    const { rerender } = render(<PlanRooms canvasRef={{ current: canvas }} rendererRef={rendererRef} rooms={rooms} elements={[kitchen]} cutMetres={1.2} />)
    const stamp = screen.getByTestId('model-plan-rooms').querySelector<HTMLElement>('[data-room-stamp]')!
    Object.defineProperty(stamp, 'offsetWidth', { value: 80 })
    Object.defineProperty(stamp, 'offsetHeight', { value: 28 })
    showFrame(canvas)
    expect(stamp.style.transform).toBe('translate(480px, 400px) translate(-50%, -50%)')
    rerender(<PlanRooms canvasRef={{ current: canvas }} rendererRef={rendererRef} rooms={rooms} elements={[kitchen]} cutMetres={1.2} obstacles={[swing]} />)
    const [x, y] = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec(stamp.style.transform)!.slice(1).map(Number)
    expect(x).toBe(480)
    expect(y + 28 / 2).toBeLessThan(300 + 2.55 * 40)
  })

  it('hands a wheel over a stamp to the canvas, so zoom never stalls on a label', () => {
    const { canvas, rendererRef } = stage()
    const onWheel = vi.fn()
    canvas.addEventListener('wheel', onWheel)
    render(<PlanRooms canvasRef={{ current: canvas }} rendererRef={rendererRef} rooms={[{ globalId: 'room-k', name: 'Küche', area: null }]} elements={[kitchen]} cutMetres={1.2} />)
    showFrame(canvas)
    screen.getByTestId('model-plan-rooms').querySelector('[data-room-stamp]')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }))
    expect(onWheel).toHaveBeenCalledWith(expect.objectContaining({ deltaY: 120 }))
  })
})

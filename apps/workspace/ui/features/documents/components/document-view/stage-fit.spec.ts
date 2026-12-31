import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawingExtents, useExtentsFit, usePlanStage, useStageFoot } from './stage-fit'

const rectOf = (top: number, bottom: number, height = bottom - top) => ({ top, bottom, height, left: 0, right: 320, width: 320 }) as DOMRect

function stage() {
  const view = document.createElement('div')
  view.dataset.testid = 'document-view'
  const well = document.createElement('div')
  view.append(well)
  document.body.append(view)
  vi.spyOn(well, 'getBoundingClientRect').mockReturnValue(rectOf(100, 700))
  return { view, well }
}

function sheet(view: HTMLElement, { parentTop, offsetTop, height }: { parentTop: number; offsetTop: number; height: number }) {
  const parent = document.createElement('div')
  const node = document.createElement('section')
  node.setAttribute('data-stage-cover', '')
  parent.append(node)
  view.append(parent)
  vi.spyOn(parent, 'getBoundingClientRect').mockReturnValue(rectOf(parentTop, parentTop + 600))
  Object.defineProperty(node, 'offsetParent', { get: () => parent })
  Object.defineProperty(node, 'offsetTop', { get: () => offsetTop })
  Object.defineProperty(node, 'offsetHeight', { get: () => height })
  return node
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the foot a sheet covers', () => {
  it('is the well under the sheet’s laid-out top, a sheet still sliding in counted whole', () => {
    const { view, well } = stage()
    sheet(view, { parentTop: 100, offsetTop: 400, height: 200 })
    const { result } = renderHook(() => useStageFoot(well, 'open'))
    expect(result.current).toBe(200)
  })

  it('is nothing while no sheet is open or a sheet is hidden', () => {
    const { view, well } = stage()
    sheet(view, { parentTop: 100, offsetTop: 400, height: 0 })
    const { result } = renderHook(() => useStageFoot(well, 'closed'))
    expect(result.current).toBe(0)
  })
})

describe('the plan stage beside the tool rail', () => {
  it('ends a gap before the rail, so no card opens under it', () => {
    const { well } = stage()
    const rail = document.createElement('div')
    rail.dataset.testid = 'plan-rail'
    const tools = document.createElement('div')
    rail.append(tools)
    well.append(rail)
    vi.spyOn(tools, 'getBoundingClientRect').mockReturnValue({ left: 250, width: 48 } as DOMRect)

    const { result } = renderHook(() => usePlanStage(well))

    expect(result.current()).toMatchObject({ left: 12, right: 238 })
  })
})

describe('the band a card beside a mark fills', () => {
  it('ends 12 px above the plan’s bar, and above the well’s foot without one', () => {
    const { well } = stage()
    const { result } = renderHook(() => usePlanStage(well))
    expect(result.current()).toEqual({ top: 112, bottom: 688 })
    const dock = document.createElement('div')
    dock.dataset.testid = 'pdf-controls-dock'
    const bar = document.createElement('div')
    dock.append(bar)
    well.append(dock)
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(rectOf(640, 684))
    expect(result.current()).toEqual({ top: 112, bottom: 628 })
  })
})

describe('fitting a narrow pane to its drawing', () => {
  const rooms = [{ points: [[0.2, 0.2], [0.4, 0.2], [0.4, 0.5]] as [number, number][] }, { points: [[0.5, 0.3], [0.7, 0.3], [0.7, 0.6]] as [number, number][] }]

  it('spans the read rooms, a little padded, and nothing without them', () => {
    const box = drawingExtents(rooms)
    expect(box?.map((edge) => Number(edge.toFixed(2)))).toEqual([0.17, 0.17, 0.73, 0.63])
    expect(drawingExtents([])).toBeNull()
  })

  it('frames it once, only under 480 px and only when nothing else is shown', () => {
    const { well } = stage()
    Object.defineProperty(well, 'clientWidth', { configurable: true, get: () => 320 })
    const look = vi.fn()
    const view = renderHook((idle: boolean) => useExtentsFit({ well, file: 'doc-1', page: 1, rooms, idle, look }), { initialProps: false })
    expect(look).not.toHaveBeenCalled()
    view.rerender(true)
    expect(look).toHaveBeenCalledTimes(1)
    expect(look.mock.calls[0]?.[0]).toMatchObject({ page: 1, fill: true })
    view.rerender(true)
    expect(look).toHaveBeenCalledTimes(1)
  })

  it('leaves a pane 480 px or wider at the sheet’s fit', () => {
    const { well } = stage()
    Object.defineProperty(well, 'clientWidth', { configurable: true, get: () => 640 })
    const look = vi.fn()
    renderHook(() => useExtentsFit({ well, file: 'doc-1', page: 1, rooms, idle: true, look }))
    expect(look).not.toHaveBeenCalled()
  })
})

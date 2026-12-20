import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { usePlanDoorSwings } from './use-plan-door-swings'

const leaf = { start: { x: 1, y: 2 }, end: { x: 1, y: 3 } }
const drawDoorSwings = vi.fn(async () => [leaf])
vi.mock('../lib/plan-drawing', () => ({ drawDoorSwings: (...args: unknown[]) => drawDoorSwings(...(args as [])) }))

const renderer = {} as RendererLike
const props = (cutMetres: number | null) => ({ rendererRef: { current: renderer }, openingsRef: { current: null }, ready: true, cutMetres, hidden: null, isolated: new Set([7]) })

describe('usePlanDoorSwings', () => {
  it('draws the doors at the cut once it settles, keeping to what is shown', async () => {
    const { result } = renderHook(() => usePlanDoorSwings(props(1)))
    expect(result.current).toEqual([])
    await waitFor(() => expect(result.current).toEqual([leaf]))
    expect(drawDoorSwings).toHaveBeenLastCalledWith(renderer, 1, { hidden: null, isolated: new Set([7]) }, null)
  })

  it('drops the swings of the last cut as soon as the cut moves or goes', async () => {
    const { result, rerender } = renderHook(({ cut }) => usePlanDoorSwings(props(cut)), { initialProps: { cut: 1 as number | null } })
    await waitFor(() => expect(result.current).toEqual([leaf]))
    rerender({ cut: 1.2 })
    expect(result.current).toEqual([])
    rerender({ cut: null })
    expect(result.current).toEqual([])
  })
})

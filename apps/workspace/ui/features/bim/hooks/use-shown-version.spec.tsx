import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Versioned } from '../lib/async-request'
import type { BimViewerElement } from '../lib/model-index'
import { useShownVersion } from './use-shown-version'

const wall = (expressId: number): BimViewerElement[] => [{ globalId: 'g-w1', expressId, ifcType: 'IfcWall', name: null, storeyName: null }]
const answer = <T,>(data: T | null, readAt: string | null): Versioned<T> => ({ data, readAt, isLoading: data === null, error: null })
const FIRST = { elements: answer(wall(1), 'monday'), source: answer('first.ifc', 'monday'), drawn: true, modelId: 'm-1' as string | null }
const mounted = (initialProps = FIRST) =>
  renderHook(({ modelId, elements, source, drawn }: typeof FIRST) => useShownVersion(modelId, elements, source, drawn), { initialProps })
const NEXT = { ...FIRST, elements: answer(wall(7), 'tuesday'), source: answer('second.ifc', 'tuesday') }

describe('the version on the stage', () => {
  it('stays the older, list and drawing alike, until the canvas has drawn the newer', () => {
    const { result, rerender } = mounted()
    rerender({ ...FIRST, elements: NEXT.elements })
    expect(result.current).toMatchObject({ readAt: 'monday', elements: wall(1), newerSourceUrl: null })
    rerender(NEXT)
    expect(result.current).toMatchObject({ readAt: 'monday', elements: wall(1), sourceUrl: 'first.ifc', newerSourceUrl: 'second.ifc' })

    act(() => result.current.onNewerShown())
    expect(result.current).toMatchObject({ readAt: 'tuesday', elements: wall(7) })
  })

  it('never asks the open canvas to start over, and still names the newest file to one that opens later', () => {
    const { result, rerender } = mounted()
    rerender(NEXT)
    act(() => result.current.onNewerShown())
    expect(result.current).toMatchObject({ sourceUrl: 'first.ifc', newerSourceUrl: 'second.ifc' })
  })

  it('goes to the newer at once where nothing is drawn', () => {
    const { result, rerender } = mounted({ ...FIRST, drawn: false })
    rerender({ ...NEXT, drawn: false })
    expect(result.current).toMatchObject({ readAt: 'tuesday', sourceUrl: 'second.ifc', newerSourceUrl: null })
  })

  it('opens the file again when the same version is asked for anew', () => {
    const { result, rerender } = mounted()
    rerender({ ...FIRST, source: answer('first-again.ifc', 'monday') })
    expect(result.current).toMatchObject({ sourceUrl: 'first-again.ifc', newerSourceUrl: null })
  })

  it('shows nothing of one model under another', () => {
    const { result, rerender } = mounted()
    rerender({ ...FIRST, modelId: 'm-2', elements: answer<BimViewerElement[]>(null, null), source: answer<string>(null, null) })
    expect(result.current).toMatchObject({ elements: null, sourceUrl: null, newerSourceUrl: null })
  })
})

import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Versioned } from '../lib/async-request'
import type { BimViewerElement } from '../lib/model-index'
import type { BimModelHeaderView } from '../lib/model-header'
import { useShownVersion } from './use-shown-version'
import { useDrawnHeader } from './use-stage-version'

const wall = (expressId: number): BimViewerElement[] => [{ globalId: 'g-w1', expressId, ifcType: 'IfcWall', name: null, storeyName: null }]
const answer = <T,>(data: T | null, readAt: string | null): Versioned<T> => ({ data, readAt, isLoading: data === null, error: null })
const FIRST = { elements: answer(wall(1), 'monday'), source: answer('first.ifc', 'monday'), drawn: true, modelId: 'm-1' as string | null }
const mounted = (initialProps = FIRST) =>
  renderHook(({ modelId, elements, source, drawn }: typeof FIRST) => useShownVersion(modelId, elements, source, drawn), { initialProps })
const NEXT = { ...FIRST, elements: answer(wall(7), 'tuesday'), source: answer('second.ifc', 'tuesday') }

describe('the version on the stage', () => {
  it('stays the one a person looks at, however many newer ones come, and offers the newest', () => {
    const { result, rerender } = mounted()
    rerender({ ...FIRST, elements: NEXT.elements })
    expect(result.current).toMatchObject({ readAt: 'monday', elements: wall(1), newer: null })
    rerender(NEXT)
    rerender({ ...FIRST, elements: answer(wall(9), 'wednesday'), source: answer('third.ifc', 'wednesday') })
    expect(result.current).toMatchObject({ readAt: 'monday', elements: wall(1), sourceUrl: 'first.ifc', newerSourceUrl: null, newer: 'offered' })

    act(() => result.current.showNewer())
    expect(result.current).toMatchObject({ readAt: 'monday', newerSourceUrl: 'third.ifc', newer: 'opening' })
    act(() => result.current.onNewerShown())
    expect(result.current).toMatchObject({ readAt: 'wednesday', elements: wall(9), newer: null })
  })

  it('never asks the open canvas to start over, and still names the drawn file to one that opens later', () => {
    const { result, rerender } = mounted()
    rerender(NEXT)
    act(() => result.current.showNewer())
    act(() => result.current.onNewerShown())
    expect(result.current).toMatchObject({ sourceUrl: 'first.ifc', newerSourceUrl: 'second.ifc' })
  })

  it('keeps the drawn one when a canvas that opens again reports it, though a newer one waits', () => {
    const { result, rerender } = mounted()
    rerender(NEXT)
    act(() => result.current.onNewerShown())
    expect(result.current).toMatchObject({ readAt: 'monday', newer: 'offered' })
  })

  it('offers the newer one again when it could not be drawn', () => {
    const { result, rerender } = mounted()
    rerender(NEXT)
    act(() => result.current.showNewer())
    act(() => result.current.onNewerFailed())
    expect(result.current).toMatchObject({ readAt: 'monday', newerSourceUrl: null, newer: 'refused' })
    act(() => result.current.showNewer())
    expect(result.current).toMatchObject({ newerSourceUrl: 'second.ifc', newer: 'opening' })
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

describe('what is said about the drawn version', () => {
  const header = (extractedAt: string, id = 'm-1') => ({ id, extractedAt }) as BimModelHeaderView
  const saidOf = (listed: BimModelHeaderView, readAt: string | null) =>
    renderHook(({ listed, readAt }: { listed: BimModelHeaderView; readAt: string | null }) => useDrawnHeader(listed, readAt), { initialProps: { listed, readAt } })

  it('stays with the drawn one while the list speaks of newer ones, and goes on to the one that is drawn next', () => {
    const [monday, tuesday, wednesday] = ['monday', 'tuesday', 'wednesday'].map((day) => header(day))
    const { result, rerender } = saidOf(monday, 'monday')
    rerender({ listed: tuesday, readAt: 'monday' })
    rerender({ listed: wednesday, readAt: 'monday' })
    expect(result.current).toBe(monday)
    rerender({ listed: wednesday, readAt: 'tuesday' })
    expect(result.current).toBe(tuesday)
    rerender({ listed: wednesday, readAt: 'wednesday' })
    expect(result.current).toBe(wednesday)
  })

  it('takes nothing over from another model', () => {
    const { result, rerender } = saidOf(header('monday'), 'monday')
    const other = header('tuesday', 'm-2')
    rerender({ listed: other, readAt: 'monday' })
    expect(result.current).toBe(other)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { DETAIL_SAMPLE, countingOperators, usePdfPagePaints, type CanvasPaint } from './use-pdf-page-paints'

const base = (page: number): CanvasPaint => ({ layer: 'base', page, ms: 12.4, operators: 40, pixels: 2_000_000 })
const detail: CanvasPaint = { layer: 'detail', page: 2, ms: 230.6, operators: 9000, pixels: 4_150_000 }

const clockAt = (ms: number) => vi.spyOn(performance, 'now').mockReturnValue(ms)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the paints a PDF view reports', () => {
  it('reports only the first page drawn of an opening as first, timed from the ask', () => {
    clockAt(1000)
    const onPainted = vi.fn()
    const { result } = renderHook(() => usePdfPagePaints({ src: '/a', attempt: 0, password: null, onPainted }))

    clockAt(1840)
    result.current?.(base(1))
    result.current?.(base(2))

    expect(onPainted).toHaveBeenCalledTimes(1)
    expect(onPainted).toHaveBeenCalledWith({ phase: 'first', page: 1, ms: 840, operators: 40, megapixels: 2, sampled: 1 })
  })

  it('reports every detail paint of an opening drawn into the sample, each with its own time and the share sampled', () => {
    vi.spyOn(Math, 'random').mockReturnValue(DETAIL_SAMPLE - 0.01)
    const onPainted = vi.fn()
    const { result } = renderHook(() => usePdfPagePaints({ src: '/a', attempt: 0, password: null, onPainted }))

    result.current?.(detail)
    result.current?.(detail)

    expect(onPainted).toHaveBeenCalledTimes(2)
    expect(onPainted).toHaveBeenLastCalledWith({ phase: 'detail', page: 2, ms: 231, operators: 9000, megapixels: 4.2, sampled: 0.1 })
  })

  it('reports no detail paint of an opening outside the sample, and still its first page', () => {
    vi.spyOn(Math, 'random').mockReturnValue(DETAIL_SAMPLE)
    const onPainted = vi.fn()
    const { result } = renderHook(() => usePdfPagePaints({ src: '/a', attempt: 0, password: null, onPainted }))

    result.current?.(detail)
    result.current?.(base(1))
    result.current?.(detail)

    expect(onPainted.mock.calls.map(([paint]) => paint.phase)).toEqual(['first'])
  })

  it('draws the sample again for each opening', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const onPainted = vi.fn()
    const { result, rerender } = renderHook(({ src }) => usePdfPagePaints({ src, attempt: 0, password: null, onPainted }), {
      initialProps: { src: '/a' },
    })
    result.current?.(detail)

    random.mockReturnValue(0)
    rerender({ src: '/b' })
    result.current?.(detail)

    expect(onPainted.mock.calls.map(([paint]) => paint.phase)).toEqual(['detail'])
  })

  it('starts the clock again for another file and for another attempt', () => {
    clockAt(0)
    const onPainted = vi.fn()
    const { result, rerender } = renderHook(
      ({ src, attempt }) => usePdfPagePaints({ src, attempt, password: null, onPainted }),
      { initialProps: { src: '/a', attempt: 0 } },
    )
    result.current?.(base(1))

    clockAt(5000)
    rerender({ src: '/b', attempt: 0 })
    clockAt(5300)
    result.current?.(base(1))

    clockAt(9000)
    rerender({ src: '/b', attempt: 1 })
    clockAt(9100)
    result.current?.(base(1))

    expect(onPainted.mock.calls.map(([paint]) => [paint.phase, paint.ms])).toEqual([
      ['first', 0],
      ['first', 300],
      ['first', 100],
    ])
  })

  it('hands the canvas nothing to call when nobody listens, so no page counts its operations', () => {
    const { result } = renderHook(() => usePdfPagePaints({ src: '/a', attempt: 0, password: null }))

    expect(result.current).toBeUndefined()
  })
})

describe('counting the operations of a paint', () => {
  it('keeps the highest operation run, and lets every one run', () => {
    const tally = { operators: 0 }
    const filter = countingOperators(tally)

    expect([0, 1, 2, 1].map((index) => filter(index))).toEqual([true, true, true, true])
    expect(tally.operators).toBe(3)
  })
})

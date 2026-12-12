import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PdfDocumentViewProps } from '../components/pdf-document-view-props'
import { usePdfFocusFrame } from './use-pdf-focus-frame'

const frames = new Map<number, FrameRequestCallback>()
let next = 0

beforeEach(() => {
  frames.clear()
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    next += 1
    frames.set(next, run)
    return next
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
})

afterEach(() => vi.unstubAllGlobals())

const rect = { left: 0, top: 0, width: 1000, height: 700 } as DOMRect
type Focus = PdfDocumentViewProps['focus']
const onAnswer: Focus = { page: 1, y: 0.5, key: 'answer', box: [0.2, 0.2, 0.3, 0.3] }

function viewer() {
  const scrollTo = vi.fn()
  const frame = { clientWidth: 800, clientHeight: 600, scrollLeft: 0, scrollTop: 0, getBoundingClientRect: () => rect, scrollTo }
  const page = { offsetWidth: 1000, offsetHeight: 700, getBoundingClientRect: () => rect }
  const refs = {
    scrollRef: { current: frame as unknown as HTMLDivElement },
    pageRefs: { current: new Map([[1, page as unknown as HTMLDivElement]]) },
    zoomRef: { current: 1 },
    maxZoomRef: { current: 20 },
    setZoom: vi.fn(),
  }
  return { scrollTo, refs }
}

const flush = () => {
  for (const [id, run] of [...frames]) {
    frames.delete(id)
    run(0)
  }
}

describe('framing a focus with a box', () => {
  it('lets a later plain focus win over the box still settling', () => {
    const { scrollTo, refs } = viewer()
    const view = renderHook((focus: Focus) => usePdfFocusFrame({ focus, ready: true, ...refs }), { initialProps: onAnswer })
    view.rerender({ page: 1, y: 0.8, key: 'annotation' })
    flush()
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('settles on the box when nothing replaces it', () => {
    const { scrollTo, refs } = viewer()
    renderHook(() => usePdfFocusFrame({ focus: onAnswer, ready: true, ...refs }))
    flush()
    expect(scrollTo).toHaveBeenCalled()
  })
})

describe('framing a focus under a sheet', () => {
  const low: Focus = { page: 1, y: 0.65, key: 'change', box: [0.2, 0.6, 0.3, 0.7] }
  const scrolledTop = (scrollTo: { mock: { lastCall?: readonly unknown[] } }): number | undefined =>
    (scrollTo.mock.lastCall?.[0] as ScrollToOptions | undefined)?.top

  it('centres the box in the band above the sheet’s foot', () => {
    const { scrollTo, refs } = viewer()
    renderHook(() => usePdfFocusFrame({ focus: low, ready: true, foot: 300, ...refs }))
    flush()
    expect(scrolledTop(scrollTo)).toBeCloseTo(455 - 150)
  })

  it('frames the box again when a sheet rises over it, and stays put when the sheet goes', () => {
    const { scrollTo, refs } = viewer()
    const view = renderHook((foot: number) => usePdfFocusFrame({ focus: low, ready: true, foot, ...refs }), { initialProps: 0 })
    flush()
    expect(scrolledTop(scrollTo)).toBeCloseTo(455 - 300)
    view.rerender(300)
    flush()
    expect(scrolledTop(scrollTo)).toBeCloseTo(455 - 150)
    const calls = scrollTo.mock.calls.length
    view.rerender(0)
    flush()
    expect(scrollTo.mock.calls).toHaveLength(calls)
  })
})

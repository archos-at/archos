import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PdfDocumentViewProps } from '../components/pdf-document-view-props'
import type { Glide } from './use-pdf-glide'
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
    glide: { start: ({ land }: Glide) => land() },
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
    refs.glide.start = () => {}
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

describe('going back from a box', () => {
  const travelling = () => {
    const { refs } = viewer()
    const started: Glide[] = []
    refs.scrollRef.current.scrollTop = 40
    refs.glide.start = (glide) => {
      started.push(glide)
      refs.zoomRef.current = glide.zoom
      glide.land()
    }
    refs.scrollRef.current.scrollTo = ((to: ScrollToOptions) => {
      refs.scrollRef.current.scrollTop = to.top ?? 0
      refs.scrollRef.current.scrollLeft = to.left ?? 0
    }) as HTMLDivElement['scrollTo']
    const view = renderHook((focus: Focus) => usePdfFocusFrame({ focus, ready: true, ...refs }), { initialProps: onAnswer })
    return { refs, started, view }
  }
  const back: Focus = { page: 1, y: 0.5, key: 'back', back: 'home' }

  it('returns to the view the box was reached from, across boxes in between', () => {
    const { refs, view } = travelling()
    view.rerender({ ...onAnswer, key: 'other', box: [0.6, 0.6, 0.7, 0.7] })
    view.rerender(back)
    expect(refs.zoomRef.current).toBe(1)
    expect(refs.scrollRef.current.scrollTop).toBe(40)
  })

  it('forgets the way back where the reader chose to stay, and starts the next one here', () => {
    const { refs, started, view } = travelling()
    const here = refs.scrollRef.current.scrollTop
    view.rerender({ ...back, key: 'stayed', back: 'stay' })
    expect(started).toHaveLength(1)
    view.rerender({ ...onAnswer, key: 'again' })
    view.rerender(back)
    expect(refs.scrollRef.current.scrollTop).toBe(here)
  })

  it('leaves the view alone once the reader has moved it', () => {
    const { refs, started, view } = travelling()
    refs.scrollRef.current.scrollTop += 200
    view.rerender(back)
    expect(started).toHaveLength(1)
  })
})

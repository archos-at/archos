import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { PdfPageCanvas } from './pdf-page-canvas'

vi.mock('../lib/pdfjs-runtime', () => ({
  readPageTextItems: vi.fn(() => new Promise(() => {})),
  renderTextLayer: vi.fn(() => new Promise(() => {})),
}))

interface RenderCall {
  width: number
  canvas: HTMLCanvasElement
  finish: () => void
  cancelled: boolean
}

function fakeDoc(userUnit = 1) {
  const calls: RenderCall[] = []
  const page = {
    userUnit,
    recordedBBoxes: null as object | null,
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 850 * scale }),
    render: ({ viewport, canvas }: { viewport: { width: number }; canvas: HTMLCanvasElement }) => {
      let finish = (): void => {}
      let fail = (_: unknown): void => {}
      const promise = new Promise<void>((resolve, reject) => {
        finish = resolve
        fail = reject
      })
      const call: RenderCall = { width: viewport.width, canvas, finish, cancelled: false }
      calls.push(call)
      return {
        promise,
        cancel: () => {
          call.cancelled = true
          page.recordedBBoxes ??= { halfFilled: true }
          fail(new Error('Rendering cancelled'))
        },
      }
    },
    cleanup: () => {},
  }
  return { doc: { getPage: () => Promise.resolve(page) } as unknown as PDFDocumentProxy, calls, page }
}

const viewSignal = { subscribe: () => () => {}, emit: vi.fn() }

const canvasAt = (doc: PDFDocumentProxy, targetWidth: number, frame: HTMLElement | null = null, name?: string) => (
  <PdfPageCanvas
    doc={doc}
    pageNumber={1}
    label="Page 1"
    name={name}
    zoom={1}
    targetWidth={targetWidth}
    defaultAspect={850 / 600}
    marks={null}
    searchMarks={null}
    regions={null}
    fuzzy={false}
    ping={0}
    onPassage={() => {}}
    onMiss={() => {}}
    onBase={() => {}}
    registerRef={() => {}}
    frameRef={{ current: frame }}
    viewSignal={viewSignal}
    moving={{ active: false }}
  />
)

const settle = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('PdfPageCanvas', () => {
  it('says the name of a page that has one', () => {
    const { doc } = fakeDoc()
    const view = render(canvasAt(doc, 1000, null, 'Kosten'))
    expect(view.getByTestId('pdf-page-name').textContent).toBe('Kosten')
    expect(view.getByLabelText('Page 1, Kosten')).toBeTruthy()
    view.rerender(canvasAt(doc, 1000))
    expect(view.queryByTestId('pdf-page-name')).toBeNull()
  })

  it('asks for the sharp part again once the whole page is painted', async () => {
    const { doc, calls } = fakeDoc()
    render(canvasAt(doc, 1000))
    await settle(0)
    viewSignal.emit.mockClear()
    calls[0].finish()
    await settle(0)
    expect(viewSignal.emit).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['settles within a pixel of the cancelled size', [1000, 1001]],
    ['bounces back to the cancelled size', [1000, 800, 1000]],
  ])('draws the page again when a render is cancelled and the width %s', async (_, widths) => {
    const { doc, calls } = fakeDoc()
    const view = render(canvasAt(doc, widths[0]))
    await settle(0)
    expect(calls).toHaveLength(1)
    for (const width of widths.slice(1)) {
      view.rerender(canvasAt(doc, width))
      await settle(20)
    }
    await settle(1000)
    expect(calls[0].cancelled).toBe(true)
    expect(calls.filter((call) => !call.cancelled)).toHaveLength(1)
  })

  it('forgets what a cancelled first paint recorded, and keeps what a finished one did', async () => {
    const { doc, calls, page } = fakeDoc()
    const view = render(canvasAt(doc, 1000))
    await settle(0)
    view.rerender(canvasAt(doc, 800))
    await settle(1000)
    expect(calls[0].cancelled).toBe(true)
    expect(page.recordedBBoxes).toBeNull()
    const whole = {}
    page.recordedBBoxes = whole
    calls[1].finish()
    await settle(0)
    view.unmount()
    expect(page.recordedBBoxes).toBe(whole)
  })

  it('lays the text over the glyphs of a page measured in larger units', async () => {
    const { doc } = fakeDoc(3)
    const view = render(canvasAt(doc, 1200))
    await settle(0)
    expect(view.getByTestId('pdf-text-layer').style.getPropertyValue('--total-scale-factor')).toBe('6')
  })

  it('keeps a finished page when the width moves by less than the raster tolerance', async () => {
    const { doc, calls } = fakeDoc()
    const view = render(canvasAt(doc, 1000))
    await settle(0)
    calls[0].finish()
    await settle(0)
    view.rerender(canvasAt(doc, 1001))
    await settle(1000)
    expect(calls).toHaveLength(1)
  })

  it('redraws a finished page after a real resize', async () => {
    const { doc, calls } = fakeDoc()
    const view = render(canvasAt(doc, 1000))
    await settle(0)
    calls[0].finish()
    await settle(0)
    view.rerender(canvasAt(doc, 800))
    await settle(1000)
    expect(calls.map((call) => Math.round(call.width))).toEqual([1000, 800])
  })

  it('keeps the drawn page on screen, whole, until its redraw is finished', async () => {
    const { doc, calls } = fakeDoc()
    const view = render(canvasAt(doc, 1000))
    const onScreen = () => Array.from(view.container.querySelectorAll('canvas'))
    await settle(0)
    calls[0].finish()
    await settle(0)
    view.rerender(canvasAt(doc, 800))
    await settle(1000)
    expect(calls).toHaveLength(2)
    expect(onScreen()).toEqual([calls[0].canvas])
    expect(calls[0].canvas.width).toBe(1000)
    calls[1].finish()
    await settle(0)
    expect(onScreen()).toEqual([calls[1].canvas])
    expect(calls[0].canvas.width).toBe(0)
  })

  it('pre-renders against the scroll frame it sits in, not the browser window', async () => {
    const roots: Array<Element | Document | null | undefined> = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(_: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          roots.push(options?.root)
        }
        observe() {}
        disconnect() {}
      },
    )
    const frame = document.createElement('div')
    render(canvasAt(fakeDoc().doc, 1000, frame))
    await settle(0)
    expect(roots).toEqual([frame])
  })
})

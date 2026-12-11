import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { usePdfPageNavigation, type PdfPageNavigationArgs } from './use-pdf-page-navigation'

const box = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 600, width: 600 }) as DOMRect

function setup(onViewport?: PdfPageNavigationArgs['onViewport']) {
  const frame = document.createElement('div')
  const scrollTo = vi.fn()
  frame.scrollTo = scrollTo as unknown as typeof frame.scrollTo
  frame.getBoundingClientRect = () => box(0, 800)
  const page = document.createElement('div')
  page.getBoundingClientRect = () => box(-200, 1000)
  const args = (pagesSized: boolean): PdfPageNavigationArgs => ({
    focus: { page: 2, y: 0.5, key: 1 },
    onViewport,
    position: '',
    doc: { numPages: 3 } as unknown as PDFDocumentProxy,
    pagesSized,
    setCurrentPage: () => {},
    setAnnounced: () => {},
    scrollRef: { current: frame },
    pageRefs: { current: new Map([[2, page]]) },
  })
  return { args, scrollTo }
}

describe('usePdfPageNavigation', () => {
  it('scrolls to a focus only once the pages have their size', () => {
    const { args, scrollTo } = setup()
    const view = renderHook((props: PdfPageNavigationArgs) => usePdfPageNavigation(props), { initialProps: args(false) })
    expect(scrollTo).not.toHaveBeenCalled()
    view.rerender(args(true))
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })

  it('reports the page in view once the pages have their size, before anyone scrolls', async () => {
    const onViewport = vi.fn()
    const { args } = setup(onViewport)
    const view = renderHook((props: PdfPageNavigationArgs) => usePdfPageNavigation(props), { initialProps: args(false) })
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(onViewport).not.toHaveBeenCalled()

    view.rerender(args(true))
    await waitFor(() => expect(onViewport).toHaveBeenCalledTimes(1))
    expect(onViewport).toHaveBeenCalledWith({ page: 2, y: 0.6 })
  })
})

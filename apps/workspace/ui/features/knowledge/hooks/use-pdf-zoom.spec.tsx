import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRef, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { createViewSignal, type ZoomAnchor } from '../components/pdf-document-view-helpers'
import { ContentTransform } from '../lib/content-transform'
import { usePdfZoom } from './use-pdf-zoom'

const FRAME_HEIGHT = 600
const GAP = 12
const PAGES = [1, 2, 3]

const pageWidth = (frameWidth: number) => frameWidth - 24
const pageHeight = (frameWidth: number) => pageWidth(frameWidth) * 1.4
const pageTop = (page: number, frameWidth: number) => (page - 1) * (pageHeight(frameWidth) + GAP)

const rect = (left: number, top: number) => ({ left, top, x: left, y: top, width: 0, height: 0, right: left, bottom: top }) as DOMRect

function Viewer({ frameWidth }: { frameWidth: number }) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const pageRefs = useRef(new Map<number, HTMLDivElement>())
  const anchorRef = useRef<ZoomAnchor | null>(null)
  const zoomRef = useRef(1)
  const maxZoomRef = useRef(8)
  const [stackTransform] = useState(() => new ContentTransform())
  const [viewSignal] = useState(createViewSignal)
  const [zoom, setZoom] = useState(1)
  const { setContentNode } = usePdfZoom({
    scrollRef,
    contentRef,
    pageRefs,
    anchorRef,
    zoomRef,
    maxZoomRef,
    stackTransform,
    viewSignal,
    doc: DOC,
    zoom,
    setZoom,
    maxZoom: 8,
    targetWidth: pageWidth(frameWidth),
    frameWidth,
  })
  return (
    <div
      data-testid="frame"
      ref={(node) => {
        scrollRef.current = node
        if (!node) return
        Object.defineProperty(node, 'clientWidth', { configurable: true, value: frameWidth })
        Object.defineProperty(node, 'clientHeight', { configurable: true, value: FRAME_HEIGHT })
        node.getBoundingClientRect = () => rect(0, 0)
      }}
    >
      <div
        ref={(node) => {
          setContentNode(node)
          if (node) node.getBoundingClientRect = () => rect(-scrollRef.current!.scrollLeft, -scrollRef.current!.scrollTop)
        }}
      >
        {PAGES.map((page) => (
          <div
            key={page}
            ref={(node) => {
              if (!node) return
              pageRefs.current.set(page, node)
              const size = { offsetLeft: 12, offsetTop: pageTop(page, frameWidth), offsetWidth: pageWidth(frameWidth), offsetHeight: pageHeight(frameWidth) }
              for (const [name, value] of Object.entries(size)) Object.defineProperty(node, name, { configurable: true, value })
            }}
          />
        ))}
      </div>
    </div>
  )
}

const DOC = {} as PDFDocumentProxy

const centreShare = (frameWidth: number, page: number) =>
  (screen.getByTestId('frame').scrollTop + FRAME_HEIGHT / 2 - pageTop(page, frameWidth)) / pageHeight(frameWidth)

function readAt(frameWidth: number, scrollTop: number): void {
  const frame = screen.getByTestId('frame')
  frame.scrollTop = scrollTop
  fireEvent.scroll(frame)
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the reader’s place when the stage changes width', () => {
  const onPageTwo = pageTop(2, 900) + 0.66 * pageHeight(900) - FRAME_HEIGHT / 2

  it('keeps what is in the middle of the frame there, narrower and back again', () => {
    const { rerender } = render(<Viewer frameWidth={900} />)
    readAt(900, onPageTwo)

    rerender(<Viewer frameWidth={600} />)
    expect(centreShare(600, 2)).toBeCloseTo(0.66, 3)

    rerender(<Viewer frameWidth={900} />)
    expect(centreShare(900, 2)).toBeCloseTo(0.66, 3)
  })

  it('does not take the scroll the browser makes on the new width for the reader’s', () => {
    const { rerender } = render(<Viewer frameWidth={600} />)
    readAt(600, pageTop(2, 600) + 0.66 * pageHeight(600) - FRAME_HEIGHT / 2)

    const frame = screen.getByTestId('frame')
    Object.defineProperty(frame, 'clientWidth', { configurable: true, value: 900 })
    readAt(600, 0)
    rerender(<Viewer frameWidth={900} />)

    expect(centreShare(900, 2)).toBeCloseTo(0.66, 3)
  })

  it('leaves a reader at the head of the document at its head', () => {
    const { rerender } = render(<Viewer frameWidth={600} />)
    readAt(600, 0)

    rerender(<Viewer frameWidth={900} />)

    expect(screen.getByTestId('frame').scrollTop).toBe(0)
  })
})

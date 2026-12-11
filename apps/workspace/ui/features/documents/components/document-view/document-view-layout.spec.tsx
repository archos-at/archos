import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { PRODUCT_NAME } from '@/lib/brand'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'

let reportedWidth = 0
const observers: Array<() => void> = []

class ManualResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(): void {
    observers.push(() => this.callback([], this as unknown as ResizeObserver))
  }
  unobserve(): void {}
  disconnect(): void {}
}

const reflowTo = (width: number) =>
  act(() => {
    reportedWidth = width
    for (const fire of observers) fire()
  })

const view = () => screen.getByTestId('document-view')

let restore: () => void = () => {}

beforeEach(() => {
  const originalObserver = globalThis.ResizeObserver
  const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => reportedWidth })
  globalThis.ResizeObserver = ManualResizeObserver as unknown as typeof globalThis.ResizeObserver
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))
  restore = () => {
    globalThis.ResizeObserver = originalObserver
    if (descriptor) Object.defineProperty(HTMLElement.prototype, 'clientWidth', descriptor)
    observers.length = 0
    reportedWidth = 0
  }
})

afterEach(() => {
  restore()
  vi.unstubAllGlobals()
})

describe('DocumentView — one view at any width', () => {
  it('guesses wide on a page and narrow beside the conversation before it has measured', () => {
    const { unmount } = render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    expect(view()).toHaveAttribute('data-width', 'wide')
    unmount()

    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    expect(view()).toHaveAttribute('data-width', 'narrow')
  })

  it('follows its own width: Details beside the plan when wide, a sheet over it when narrow', () => {
    reportedWidth = 1100
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)
    expect(view()).toHaveAttribute('data-width', 'wide')

    openDetails()
    expect(screen.getByTestId('document-details')).toHaveAttribute('data-shape', 'side')

    reflowTo(480)
    expect(view()).toHaveAttribute('data-width', 'narrow')
    expect(screen.getByTestId('document-details')).toHaveAttribute('data-shape', 'sheet')
  })

  it('opens Details from the header word, closes them on Escape and ×, and says whether they are open', () => {
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    const toggle = screen.getByTestId('document-view-details-toggle')
    expect(screen.queryByTestId('document-details')).toBeNull()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(toggle)
    const details = screen.getByTestId('document-details')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('aria-controls', details.id)
    expect(document.activeElement).toBe(details)

    fireEvent.keyDown(details, { key: 'Escape' })
    expect(screen.queryByTestId('document-details')).toBeNull()

    fireEvent.click(toggle)
    fireEvent.click(screen.getByTestId('document-details-close'))
    expect(screen.queryByTestId('document-details')).toBeNull()
  })

  it('opens the next document with Details closed again', () => {
    const { rerender } = render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
    openDetails()
    expect(screen.getByTestId('document-details')).toBeInTheDocument()

    rerender(<DocumentView placement="page" file={{ ...mockFile, id: 'doc-2', filename: 'other.pdf' }} projectId="proj-1" />)

    expect(screen.queryByTestId('document-details')).toBeNull()
  })

  it('names the way back on a page and offers asking the agent there', () => {
    const onClose = vi.fn()
    render(<DocumentView placement="page" placeLabel="Documents" file={mockFile} projectId="proj-1" onClose={onClose} />)

    expect(screen.getByRole('button', { name: `Ask ${PRODUCT_NAME}` })).toBeInTheDocument()
    expect(screen.queryByTestId('document-view-expand')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to Documents' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('beside the conversation offers ⤢ to open as a page, and neither a way back nor asking again', () => {
    const onExpand = vi.fn()
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" onClose={() => {}} onExpand={onExpand} />)

    expect(screen.queryByTestId('document-view-back')).toBeNull()
    expect(screen.queryByTestId('document-view-ask')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open as a page' }))
    expect(onExpand).toHaveBeenCalledTimes(1)
  })
})

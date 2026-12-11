import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { roomTotals } from '@/lib/document-rooms/room-facts'
import type { RoomPageView } from '@/lib/document-rooms/wire'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'
import { KITCHEN, LIVING, read } from './plan-rooms.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
const link = vi.hoisted(() => ({ search: 'doc=doc-1' }))
const layout = vi.hoisted(() => ({ ready: true }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('@/features/knowledge/lib/picture-page', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/knowledge/lib/picture-page')>()),
  fetchPageDocument: async () => new TextEncoder().encode('%PDF-1.4\n'),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(link.search),
}))

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const DRAWING = { ...mockFile, contentTypes: ['drawing'] }
const PAGE_HEIGHT = 1000

const box = (top: number, height: number) =>
  ({ top, bottom: top + height, height, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

/** Stacks the plan's pages one frame high each in its scroll frame while `layout.ready`; `scrollIntoView` scrolls there. */
function layOutPages(): void {
  const measured = Element.prototype.getBoundingClientRect
  const frameOf = (node: Element) => node.closest<HTMLElement>('[data-testid="pdf-scroll"]')
  const pageOf = (node: Element) => (node instanceof HTMLElement ? Number(node.dataset.page) : Number.NaN)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (!layout.ready || !(this instanceof HTMLElement)) return measured.call(this)
    if (this.dataset.testid === 'pdf-scroll') return box(0, PAGE_HEIGHT)
    const frame = frameOf(this)
    const page = pageOf(this)
    if (!frame || !Number.isInteger(page) || page < 1) return measured.call(this)
    return box((page - 1) * PAGE_HEIGHT - frame.scrollTop, PAGE_HEIGHT)
  })
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    const frame = frameOf(this)
    const page = pageOf(this)
    if (frame && Number.isInteger(page)) scrollTo(frame, page)
  })
}

function scrollTo(frame: HTMLElement, page: number): void {
  frame.scrollTop = (page - 1) * PAGE_HEIGHT
  fireEvent.scroll(frame)
}

const roomsAsked = (asked: string[], page: number, documentId = 'doc-1') =>
  asked.filter((url) => url.includes(`/documents/${documentId}/rooms?page=${page}`)).length

function serve(pages: RoomPageView[] = [read([KITCHEN, LIVING])]): string[] {
  const asked: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    asked.push(url)
    if (url.includes('/calibrations'))
      return json({ calibrations: [], nextCursor: null, versionId: 'ver-1', canCalibrate: true })
    if (url.includes('/rooms'))
      return json({
        versionId: 'ver-1',
        nextCursor: null,
        canCorrect: true,
        pages,
        totals: roomTotals(pages),
      })
    if (url.endsWith('/annotations'))
      return json({ annotations: [], canAnnotate: true, canMeasure: true })
    if (url.endsWith('/preview'))
      return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  return asked
}

async function roomsSheet(): Promise<HTMLElement> {
  const layer = await screen.findByTestId('plan-rooms-1', {}, { timeout: 3000 })
  const box = 1000
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: box,
    height: box,
    right: box,
    bottom: box,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect)
  return layer.parentElement?.parentElement as HTMLElement
}

const KITCHEN_AT = { clientX: 250, clientY: 250, pointerType: 'mouse', pointerId: 1, button: 0 }

let restoreLayout = () => {}
beforeEach(() => {
  link.search = 'doc=doc-1'
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  layout.ready = true
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
  layOutPages()
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
})

describe('the rooms in the document view', () => {
  it('steps back from Details first, then closes the card, one Escape each', async () => {
    serve()
    render(<DocumentView placement="page" file={DRAWING} projectId="proj-1" />)
    const sheet = await roomsSheet()
    await waitFor(
      () => {
        fireEvent.pointerDown(sheet, KITCHEN_AT)
        fireEvent.click(sheet, KITCHEN_AT)
        expect(screen.getByTestId('plan-room-card')).toBeInTheDocument()
      },
      { timeout: 3000 }
    )

    openDetails()
    const toggle = await within(screen.getByTestId('rooms-details')).findByTestId(
      'rooms-details-toggle'
    )
    toggle.focus()
    fireEvent.keyDown(toggle, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('rooms-details')).toBeNull())
    expect(screen.getByTestId('plan-room-card')).toBeInTheDocument()

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
  })

  it('reads no rooms on a PDF that holds no drawing, though the reader may measure', async () => {
    const asked = serve()
    render(<DocumentView placement="page" file={{ ...mockFile, contentTypes: ['text'] }} projectId="proj-1" />)
    await screen.findByTestId('plan-tool-measure', {}, { timeout: 3000 })
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(asked.filter((url) => url.includes('/rooms'))).toEqual([])

    openDetails()
    await screen.findByTestId('annotations-summary-empty')
    expect(screen.queryByTestId('rooms-details')).toBeNull()
  })

  it('keeps one „Rooms“ section in Details with „Measure a room“ once, before any room was read', async () => {
    serve([])
    render(<DocumentView placement="page" file={DRAWING} projectId="proj-1" />)
    await screen.findByTestId('plan-tool-measure', {}, { timeout: 3000 })
    openDetails()

    expect(await screen.findByTestId('document-details-take-room')).toBeInTheDocument()
    expect(screen.getAllByRole('region', { name: 'Rooms' })).toHaveLength(1)
    expect(screen.queryByTestId('rooms-details-toggle')).toBeNull()
  })

  it('keeps one „Rooms“ section in Details with „Measure a room“ once, once rooms were read', async () => {
    serve()
    render(<DocumentView placement="page" file={DRAWING} projectId="proj-1" />)
    await screen.findByTestId('plan-rooms-1', {}, { timeout: 3000 })
    openDetails()

    const section = await screen.findByTestId('rooms-details')
    await waitFor(() =>
      expect(within(section).getByTestId('rooms-details-summary')).toHaveTextContent(/^2 rooms · /)
    )
    expect(within(section).getByTestId('rooms-details-toggle')).toBeInTheDocument()
    expect(screen.getAllByTestId('document-details-take-room')).toHaveLength(1)
    expect(screen.getAllByRole('region', { name: 'Rooms' })).toHaveLength(1)
  })

  it('reads the page a link opens the plan at, and not page 1 first', async () => {
    link.search = 'doc=doc-1&page=2'
    pdf.pages = [{ items: [] }, { items: [] }]
    const asked = serve()
    render(<DocumentView placement="page" file={DRAWING} projectId="proj-1" />)
    await waitFor(() => expect(asked.some((url) => url.includes('/rooms?page=2'))).toBe(true), { timeout: 3000 })
    expect(asked.filter((url) => url.includes('/rooms?page=1'))).toEqual([])
  })

  it('reads no page before the viewer says which one it shows, then the one it says', async () => {
    layout.ready = false
    pdf.pages = [{ items: [] }, { items: [] }]
    const asked = serve()
    render(<DocumentView placement="page" file={DRAWING} projectId="proj-1" />)
    await screen.findByTestId('plan-rooms-1', {}, { timeout: 3000 })
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(asked.filter((url) => url.includes('/rooms'))).toEqual([])

    layout.ready = true
    scrollTo(screen.getByTestId('pdf-scroll'), 2)
    await waitFor(() => expect(roomsAsked(asked, 2)).toBe(1), { timeout: 3000 })
    expect(roomsAsked(asked, 1)).toBe(0)
  })

  it('reads neither the next plan nor this one again at the page this one showed before', async () => {
    pdf.pages = [{ items: [] }, { items: [] }, { items: [] }]
    const asked = serve()
    const view = render(<DocumentView placement="page" file={DRAWING} projectId="proj-1" />)
    await screen.findByTestId('plan-rooms-3', {}, { timeout: 3000 })
    scrollTo(screen.getByTestId('pdf-scroll'), 3)
    await waitFor(() => expect(roomsAsked(asked, 3)).toBe(1), { timeout: 3000 })

    layout.ready = false
    view.rerender(<DocumentView placement="page" file={{ ...DRAWING, id: 'doc-2' }} projectId="proj-1" />)
    await screen.findByTestId('plan-rooms-1', {}, { timeout: 3000 })
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(roomsAsked(asked, 3, 'doc-2')).toBe(0)
    view.rerender(<DocumentView placement="page" file={DRAWING} projectId="proj-1" />)
    await screen.findByTestId('plan-rooms-1', {}, { timeout: 3000 })
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(roomsAsked(asked, 3)).toBe(1)
  })
})

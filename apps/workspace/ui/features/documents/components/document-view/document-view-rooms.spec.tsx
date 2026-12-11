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
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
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
})

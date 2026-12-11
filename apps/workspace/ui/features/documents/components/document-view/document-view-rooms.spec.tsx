import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { roomTotals } from '@/lib/document-rooms/room-facts'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'
import { KITCHEN, LIVING, read } from './plan-rooms.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('@/features/knowledge/lib/picture-page', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/knowledge/lib/picture-page')>()),
  fetchPageDocument: async () => new TextEncoder().encode('%PDF-1.4\n'),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams('doc=doc-1'),
}))

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

function serve(): void {
  const pages = [read([KITCHEN, LIVING])]
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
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
}

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
})

describe('a room’s card in the document view', () => {
  it('steps back from Details first, then closes the card, one Escape each', async () => {
    serve()
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)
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
    const sheet = layer.parentElement?.parentElement as HTMLElement
    const at = { clientX: 250, clientY: 250, pointerType: 'mouse', pointerId: 1, button: 0 }
    await waitFor(
      () => {
        fireEvent.pointerDown(sheet, at)
        fireEvent.click(sheet, at)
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
})

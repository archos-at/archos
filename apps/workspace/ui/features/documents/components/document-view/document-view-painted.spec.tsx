import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

const capture = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: capture,
}))

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }, { items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ url: 'https://example.test/plan.pdf' }),
  } as Response)
})
afterEach(() => {
  restoreLayout()
  capture.mockReset()
  vi.restoreAllMocks()
})

const paints = (): Record<string, unknown>[] =>
  capture.mock.calls.filter(([event]) => event === 'document_page_painted').map(([, properties]) => properties as Record<string, unknown>)

describe('the view says how fast it draws a page', () => {
  it('sends the first page drawn once, with the document, where it opened and how dense the page was', async () => {
    const { container } = render(<DocumentView placement="page" file={mockFile} projectId="proj-1" />)

    await waitFor(() => expect(container.querySelectorAll('[data-page]')).toHaveLength(2))
    await waitFor(() => expect(paints()).toHaveLength(1))
    expect(paints()[0]).toEqual(
      expect.objectContaining({
        phase: 'first',
        document_id: 'doc-1',
        kind: 'pdf',
        placement: 'page',
        page: expect.any(Number),
        ms: expect.any(Number),
        operators: expect.any(Number),
        megapixels: expect.any(Number),
        sampled: 1,
      }),
    )
  })

  it('says beside the conversation that it was drawn there', async () => {
    render(<DocumentView placement="beside" file={mockFile} projectId="proj-1" />)

    await waitFor(() => expect(paints()).toHaveLength(1))
    expect(paints()[0]).toEqual(expect.objectContaining({ phase: 'first', placement: 'beside' }))
  })
})

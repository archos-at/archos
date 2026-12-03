import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import type * as ReviewModule from './review/document-review'
import { FilePreviewPane } from './file-preview-pane'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), push: vi.fn<(href: string) => void>() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => nav.params,
}))

vi.mock('./review/document-review', async (importOriginal) => {
  const actual = await importOriginal<typeof ReviewModule>()
  return {
    ...actual,
    DocumentReviewMode: (props: ComponentProps<typeof ReviewModule.DocumentReviewMode>) =>
      props.open ? (
        <div data-testid="review-mode" data-tool={props.review.tool} data-mode={props.review.tape.mode} data-initial={props.initialTool} />
      ) : null,
  }
})

const DRAWING = {
  id: 'doc-1',
  filename: 'grundriss-eg.pdf',
  displayName: null,
  fileSize: 1048576,
  contentType: 'application/pdf',
  status: 'ready',
  folderId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
}

const json = (body: unknown): Response => ({ ok: true, status: 200, json: async () => body }) as Response

function serve({ canMeasure = true, canAnnotate = true } = {}) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate, canMeasure })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return { ok: false, status: 404, json: async () => ({}) } as Response
  })
}

const realMatchMedia = window.matchMedia
function media(matches: (query: string) => boolean) {
  window.matchMedia = ((query: string) => ({
    matches: matches(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  })) as unknown as typeof window.matchMedia
}

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
  nav.params = new URLSearchParams('doc=doc-1')
  nav.push.mockReset()
})
afterEach(() => {
  restoreLayout()
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
})

describe('the tools of a drawing, on the drawing', () => {
  it('names measure, room area and count in plain words, without opening anything first', async () => {
    serve()
    render(<FilePreviewPane file={DRAWING} projectId="proj-1" />)
    const strip = await screen.findByRole('toolbar', { name: 'Tools for this drawing' })
    expect(within(strip).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Measure',
      'Room area',
      'Count',
    ])
    expect(screen.queryByTestId('review-mode')).toBeNull()
  })

  it.each([
    ['Measure', 'distance'],
    ['Room area', 'room'],
  ])('„%s" opens the review in one click with that tool in hand', async (name, mode) => {
    serve()
    render(<FilePreviewPane file={DRAWING} projectId="proj-1" />)
    fireEvent.click(await screen.findByRole('button', { name }))

    const review = await screen.findByTestId('review-mode')
    expect(review.dataset.tool).toBe('measure')
    expect(review.dataset.mode).toBe(mode)
    expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/files?doc=doc-1&review=1&tool=measure', { scroll: false })
  })

  it('„Count" opens the count on the sheet, not a box in the measuring tools', async () => {
    serve()
    render(<FilePreviewPane file={DRAWING} projectId="proj-1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Count' }))

    const review = await screen.findByTestId('review-mode')
    expect(review.dataset.initial).toBe('count')
    expect(review.dataset.tool).not.toBe('measure')
    expect(review.dataset.mode).not.toBe('count')
  })

  it('is on the drawing on a phone too', async () => {
    media((query) => query.includes('40rem'))
    serve()
    render(<FilePreviewPane file={DRAWING} projectId="proj-1" onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Room area' }))
    expect((await screen.findByTestId('review-mode')).dataset.mode).toBe('room')
  })

  it('is not offered on a PDF that is no drawing, nor to a reader who may not measure', async () => {
    serve({ canMeasure: false })
    const { unmount } = render(<FilePreviewPane file={DRAWING} projectId="proj-1" />)
    await screen.findByTestId('annotations-summary-empty')
    expect(screen.queryByTestId('drawing-tools')).toBeNull()
    unmount()

    serve({ canAnnotate: false })
    render(<FilePreviewPane file={DRAWING} projectId="proj-1" />)
    await screen.findByTestId('annotations-summary-empty')
    expect(screen.queryByTestId('drawing-tools')).toBeNull()
  })
})

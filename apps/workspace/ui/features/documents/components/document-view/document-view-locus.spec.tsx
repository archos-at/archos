import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { leavePageAt, pageLeftAt } from '../../lib/page-left'
import { DocumentView } from './document-view'

const search = vi.hoisted(() => ({ current: '' }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(search.current),
}))

vi.mock('@/features/knowledge/components/pdf-document-view', () => ({
  PdfDocumentView: ({
    page,
    highlight,
    onViewport,
  }: {
    page?: number | null
    highlight?: string | null
    onViewport?: (viewport: { page: number }) => void
  }) => (
    <button
      type="button"
      data-testid="inline-viewer"
      data-page={page ?? ''}
      data-highlight={highlight ?? ''}
      onClick={() => onViewport?.({ page: 12 })}
    />
  ),
}))

const FILE = {
  id: 'doc-1',
  filename: 'brandschutz.pdf',
  displayName: null,
  fileSize: 1048576,
  contentType: 'application/pdf',
  status: 'completed',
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

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true, pilotiWakes: false })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/brandschutz.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a link to a place in the document', () => {
  it('opens the viewer at the page, with the passage to light up', async () => {
    search.current = 'doc=doc-1&page=7&highlight=Die%20maximale%20Gehwegl%C3%A4nge'
    render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    const viewer = await screen.findByTestId('inline-viewer')
    expect(viewer.dataset.page).toBe('7')
    expect(viewer.dataset.highlight).toBe('Die maximale Gehweglänge')
  })

  it('opens another document at its start', async () => {
    search.current = 'doc=doc-2&page=7&highlight=x'
    render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    const viewer = await screen.findByTestId('inline-viewer')
    expect(viewer.dataset.page).toBe('')
    expect(viewer.dataset.highlight).toBe('')
  })
})

describe('a document opened again', () => {
  beforeEach(() => window.localStorage.clear())

  it('opens at the page it was left at', async () => {
    search.current = ''
    const first = render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    const viewer = await screen.findByTestId('inline-viewer')
    expect(viewer.dataset.page).toBe('')
    fireEvent.click(viewer)
    expect(pageLeftAt('doc-1')).toBe(12)
    first.unmount()

    render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    expect((await screen.findByTestId('inline-viewer')).dataset.page).toBe('12')
  })

  it('follows a link to a place rather than the page it was left at', async () => {
    leavePageAt('doc-1', 12)
    search.current = 'doc=doc-1&page=7'
    render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    expect((await screen.findByTestId('inline-viewer')).dataset.page).toBe('7')
  })
})

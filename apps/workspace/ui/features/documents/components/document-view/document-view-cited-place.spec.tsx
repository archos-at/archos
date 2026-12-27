import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@/test-utils'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(''),
}))

const shownPages = vi.hoisted((): (number | null)[] => [])

vi.mock('@/features/knowledge/components/pdf-document-view', () => ({
  PdfDocumentView: ({
    page,
    regions,
    highlightColor,
    focus,
  }: {
    page?: number | null
    regions?: readonly { box: number[] }[] | null
    highlightColor?: string
    focus?: { page: number; key: string; box?: number[] } | null
  }) => {
    if (shownPages.at(-1) !== (page ?? null)) shownPages.push(page ?? null)
    return (
      <div
        data-testid="inline-viewer"
        data-page={page ?? ''}
        data-regions={regions?.length ?? 0}
        data-tint={highlightColor ?? ''}
        data-focus-page={focus?.page ?? ''}
        data-focus-key={focus?.key ?? ''}
        data-focus-box={focus?.box?.join(',') ?? ''}
      />
    )
  },
}))

const FILE = {
  id: 'doc-1',
  filename: 'EG_Grundriss_Index_B.pdf',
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

const cite = (key: string, box: [number, number, number, number]) =>
  act(() => {
    useFilePreviewStore.getState().setViewerTarget({ fileId: FILE.id, page: 1, passage: null, regions: [{ box }], key })
  })

beforeEach(() => {
  useFilePreviewStore.getState().setViewerTarget(null)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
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
  useFilePreviewStore.getState().setViewerTarget(null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('„An dieser Stelle öffnen“ brings the cited place into view', () => {
  it('zooms the plan to the marked region, as an answer’s letters do', async () => {
    render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    await screen.findByTestId('inline-viewer')

    cite('cite_a', [0.2, 0.4, 0.3, 0.5])

    const viewer = await screen.findByTestId('inline-viewer')
    expect(viewer.dataset.regions).toBe('1')
    expect(viewer.dataset.focusPage).toBe('1')
    expect(viewer.dataset.focusKey).toMatch(/^cited:cite_a:/)
    expect(viewer.dataset.focusBox).toBe('0.2,0.4,0.3,0.5')
  })

  it('zooms again when the same place is opened a second time', async () => {
    render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    await screen.findByTestId('inline-viewer')

    cite('cite_a', [0.2, 0.4, 0.3, 0.5])
    const first = (await screen.findByTestId('inline-viewer')).dataset.focusKey
    cite('cite_b', [0.2, 0.4, 0.3, 0.5])

    expect(screen.getByTestId('inline-viewer').dataset.focusKey).toMatch(/^cited:cite_b:/)
    expect(screen.getByTestId('inline-viewer').dataset.focusKey).not.toBe(first)
  })
  it('does not carry the place looked at on one plan over to the next', async () => {
    const view = render(<DocumentView placement="page" file={FILE} projectId="proj-1" />)
    await screen.findByTestId('inline-viewer')
    cite('cite_a', [0.2, 0.4, 0.3, 0.5])
    await waitFor(() => expect(screen.getByTestId('inline-viewer').dataset.focusKey).toMatch(/^cited:cite_a:/))

    view.rerender(<DocumentView placement="page" file={{ ...FILE, id: 'doc-2' }} projectId="proj-1" />)

    expect((await screen.findByTestId('inline-viewer')).dataset.focusKey).toBe('')
  })
  it('leaves the reader on the page read since when the view gets wider or narrower', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(480)
    const reflows: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          reflows.push(callback)
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
    render(<DocumentView placement="beside" file={FILE} projectId="proj-1" />)
    await screen.findByTestId('inline-viewer')
    act(() => useFilePreviewStore.getState().setViewerTarget({ fileId: FILE.id, page: 4, passage: null, regions: null, key: 'cite_a' }))
    await waitFor(() => expect(screen.getByTestId('inline-viewer')).toHaveAttribute('data-page', '4'))
    shownPages.length = 0

    width.mockReturnValue(1100)
    act(() => reflows.forEach((reflow) => reflow()))
    expect(screen.getByTestId('document-view')).toHaveAttribute('data-width', 'wide')
    await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))))

    expect(shownPages).toEqual([4])
  })
})

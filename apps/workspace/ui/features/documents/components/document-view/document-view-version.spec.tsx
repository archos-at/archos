import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { DocumentView } from './document-view'

const viewers = vi.hoisted(() => ({ made: 0 }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/features/knowledge/components/pdf-document-view', async () => {
  const { useState } = await import('react')
  return {
    PdfDocumentView: () => {
      const [made] = useState(() => {
        viewers.made += 1
        return viewers.made
      })
      return <div data-testid="inline-viewer" data-made={made} />
    },
  }
})

const TABLE = {
  id: 'doc-1',
  filename: 'generated/doc-1/Bettenzählung Hotel.pdf',
  displayName: 'Bettenzählung Hotel.pdf',
  fileSize: 8093,
  contentType: 'application/pdf',
  contentHash: 'sha256:v2',
  status: 'completed',
  folderId: null,
  createdAt: '2026-12-07T16:34:16.164Z',
  errorMessage: null,
  summary: null,
  pageCount: 1,
  chunkCount: 2,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
}

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const previewReads = () =>
  vi.mocked(globalThis.fetch).mock.calls.filter(([input]) => String(input).endsWith('/preview')).length

beforeEach(() => {
  viewers.made = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/annotations')) return json({ annotations: [], canAnnotate: true })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/table.pdf', contentType: 'application/pdf' })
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

describe('a document view held open while the document gets a new version (#2183)', () => {
  it('keeps its pages while only what is said about the document changes', async () => {
    const view = render(<DocumentView placement="page" file={TABLE} projectId="proj-1" />)
    const first = (await screen.findByTestId('inline-viewer')).dataset.made
    const reads = previewReads()

    view.rerender(<DocumentView placement="page" file={{ ...TABLE, summary: 'Eine Bettenzählung.' }} projectId="proj-1" />)

    expect(screen.getByTestId('inline-viewer').dataset.made).toBe(first)
    expect(previewReads()).toBe(reads)
  })

  it('loads the new version instead of drawing the one it opened with', async () => {
    const view = render(<DocumentView placement="page" file={TABLE} projectId="proj-1" />)
    const first = (await screen.findByTestId('inline-viewer')).dataset.made
    const reads = previewReads()

    view.rerender(<DocumentView placement="page" file={{ ...TABLE, contentHash: 'sha256:v3', fileSize: 8135 }} projectId="proj-1" />)

    await waitFor(() => expect(previewReads()).toBeGreaterThan(reads))
    expect((await screen.findByTestId('inline-viewer')).dataset.made).not.toBe(first)
  })
})

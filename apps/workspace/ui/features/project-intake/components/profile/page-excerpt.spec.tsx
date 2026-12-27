import { render, screen, waitFor } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDocumentsByNameCache, setDocumentsByNameFetch } from '@/features/documents/lib/documents-by-name'
import { resetDocumentsByIdCache, setDocumentsByIdFetch } from '@/features/documents/documents-by-id'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { fakePdfjsRuntime, fakeTextRun, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { EvidenceProjectContext } from '../evidence-chips'
import { hasExcerpt, resetExcerptDocuments, type DocumentEvidence } from './excerpt-loader'
import { PageExcerpt } from './page-excerpt'

const state = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(state))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const QUOTE = 'Fluchtniveau +18,40 m über Gelände'
const byName = vi.fn()
let restoreObservers: () => void = () => undefined

const evidence = (fileName: string, page: number, quote = QUOTE): DocumentEvidence & { page: number } => ({
  kind: 'document',
  fileName,
  page,
  quote,
})

function ui(entry: DocumentEvidence & { page: number }) {
  return (
    <EvidenceProjectContext.Provider value="project-1">
      <PageExcerpt evidence={entry} />
    </EvidenceProjectContext.Provider>
  )
}

describe('PageExcerpt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetExcerptDocuments()
    restoreObservers = installLayoutObservers()
    resetDocumentsByNameCache()
    resetDocumentsByIdCache()
    state.fail = false
    state.destroyed = 0
    state.pages = [{ items: [fakeTextRun('Schnitt A-A', 760, 120) ] }, { items: [fakeTextRun(QUOTE, 400, 220)] }]
    byName.mockImplementation(async (_path: string, init?: RequestInit) => {
      const names = (JSON.parse(String(init?.body ?? '{}')) as { names?: string[] }).names ?? []
      return new Response(
        JSON.stringify({
          documents: names
            .filter((name) => name === 'E-02 Schnitt.pdf')
            .map((name) => ({ id: 'doc-schnitt', filename: name, createdAt: '2026-10-14T08:30:00.000Z', contentType: 'application/pdf' })),
        }),
        { status: 200 }
      )
    })
    setDocumentsByNameFetch(async (path, init) =>
      path === '/api/documents/by-name' && !String(init?.body).includes('"office_shelf"')
        ? byName(path, init)
        : new Response('{"documents":[]}')
    )
  })
  afterEach(() => {
    setDocumentsByNameFetch()
    setDocumentsByIdFetch()
    restoreObservers()
  })

  describe('two project documents of one name, in different folders', () => {
    const DRAFT = '22222222-2222-4222-8222-222222222222'
    const pdf = (id: string) => ({ id, filename: 'E-02 Schnitt.pdf', createdAt: '2026-10-14T08:30:00.000Z', contentType: 'application/pdf' })

    it('draws no excerpt rather than a page of the wrong one when the evidence names only the file', async () => {
      byName.mockImplementation(async () => new Response(JSON.stringify({ documents: [pdf('doc-bestand'), pdf('doc-entwurf')] })))
      render(ui(evidence('E-02 Schnitt.pdf', 2)))
      await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'unavailable'))
    })

    it('opens the one the evidence names by id, and asks nothing by name', async () => {
      const byId = vi.fn(async (_path: string, init?: RequestInit) => {
        const ids = (JSON.parse(String(init?.body ?? '{}')) as { ids?: string[]; scope?: string }).ids ?? []
        const office = String(init?.body).includes('"office_shelf"')
        return new Response(JSON.stringify({ documents: office ? [] : ids.map(pdf) }))
      })
      setDocumentsByIdFetch(byId)
      const named = { ...evidence('E-02 Schnitt.pdf', 2), documentId: DRAFT }
      render(ui(named))

      await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'drawn'))
      expect(byName).not.toHaveBeenCalled()
      expect(byId.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toContainEqual({ projectId: 'project-1', ids: [DRAFT] })
    })
  })

  it('draws the page with the quote marked', async () => {
    render(ui(evidence('E-02 Schnitt.pdf', 2)))
    await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'drawn'))
    expect(screen.getByRole('img', { name: 'Excerpt of E-02 Schnitt.pdf, page 2' })).toBeInTheDocument()
    expect(screen.getAllByTestId('region-mark')).toHaveLength(1)
    expect(screen.queryByText(/whole page/)).toBeNull()
  })

  it('shows the whole page, and says so, when the quote is not in its text', async () => {
    render(ui(evidence('E-02 Schnitt.pdf', 1)))
    await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'drawn'))
    expect(screen.queryByTestId('region-mark')).toBeNull()
    expect(screen.getByText('The passage cannot be marked on this page. You are seeing the whole page.')).toBeInTheDocument()
  })

  it('says there is no excerpt for a file the project does not hold, or a page it does not have', async () => {
    render(ui(evidence('Verschwunden.pdf', 1)))
    await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'unavailable'))
    expect(screen.getByText(/There is no excerpt for this page/)).toBeInTheDocument()
  })

  it('says so when pdf.js will not load, rather than showing a broken frame', async () => {
    state.fail = true
    render(ui(evidence('E-02 Schnitt.pdf', 2)))
    await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'unavailable'))
  })

  it('has no excerpt for a file with no page or one that is not a PDF', () => {
    expect(hasExcerpt({ kind: 'document', fileName: 'Wohnungsliste.xlsx', page: null, quote: QUOTE })).toBe(false)
    expect(hasExcerpt(evidence('Baubeschreibung.docx', 2))).toBe(false)
  })

  it('opens one document once for several excerpts of it', async () => {
    const { unmount } = render(ui(evidence('E-02 Schnitt.pdf', 2)))
    await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'drawn'))
    unmount()
    render(ui(evidence('E-02 Schnitt.pdf', 1)))
    await waitFor(() => expect(screen.getByTestId('page-excerpt')).toHaveAttribute('data-state', 'drawn'))
    expect(state.destroyed).toBe(0)
    expect(byName).toHaveBeenCalledTimes(1)
  })
})

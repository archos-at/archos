import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { DocumentVersionListResponse, DocumentVersionView } from '@/lib/documents/lifecycle-types'
import { buildCitationModel, type CitationRef } from '../lib/citations'
import type { CitationSource } from '../types'
import { CitationPeek } from './CitationPeek'
import { CitationFace } from './source-preview/citation-face'
import { AnswerSourcesRow } from './AnswerSourcesRow'

const lifecycle = vi.hoisted(() => ({ listVersions: vi.fn() }))
vi.mock('@/lib/documents/lifecycle-client', () => ({ documentLifecycleClient: lifecycle }))

const openCurrent = vi.hoisted(() => vi.fn())
vi.mock('../hooks/use-open-current-revision', () => ({
  useOpenCurrentRevision: (projectId: string | null) => (current: unknown) => openCurrent(current, projectId),
}))

const V2 = 'cccccccc-0000-4000-8000-000000000002'
const V4 = 'cccccccc-0000-4000-8000-000000000004'
const SNIPPET = '## Fristen\n\n| Gewerk | Bis |\n| --- | --- |\n| **Statik** | [3. Mai](/app/files/7) |'

const cited = (overrides: Partial<CitationSource> = {}): CitationSource => ({
  id: `c-${overrides.number ?? 1}`,
  content: '[KB] Baubesprechung.md, p.2',
  timestamp: new Date('2026-12-01T10:00:00Z'),
  title: 'Baubesprechung',
  citationKey: 'Baubesprechung.md, p.2',
  fileName: 'Baubesprechung.md',
  kind: 'project',
  shelf: 'project',
  page: 2,
  number: 1,
  isCited: true,
  snippet: SNIPPET,
  ...overrides,
})

const refOf = (...citations: CitationSource[]): CitationRef => {
  const [document] = buildCitationModel({ citations })
  return { document: document!, locus: document!.loci[0] }
}

const version = (id: string, versionNumber: number, state: DocumentVersionView['state']) =>
  ({ id, versionNumber, state, bytesReadable: true, contentType: 'text/markdown' }) as DocumentVersionView

const listing = (documentId: string, cited: DocumentVersionView): DocumentVersionListResponse => ({
  documentId,
  lifecycle: 'active',
  publishedVersionId: V4,
  versions: [version(V4, 4, 'published'), cited],
})

beforeEach(() => {
  lifecycle.listVersions.mockReset()
  openCurrent.mockReset()
})

describe('what a cited Markdown page says about its place', () => {
  test('names no page and does not claim the whole document was cited', () => {
    render(<CitationPeek citation={refOf(cited())} snippet={SNIPPET} onOpen={() => {}} />)

    expect(document.body.textContent).not.toMatch(/p\.\s*2/)
    expect(screen.queryByText('Whole document')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open at this passage' })).toBeInTheDocument()
  })

  test('names the section when there is one', () => {
    render(<CitationPeek citation={refOf(cited({ clause: '3.1' }))} snippet={SNIPPET} />)
    expect(screen.getByText(/^Sec\.\s3\.1$/)).toBeInTheDocument()
  })

  test('says the whole document was cited only when no words were', () => {
    render(<CitationPeek citation={refOf(cited({ snippet: undefined }))} />)
    expect(screen.getByText('Whole document')).toBeInTheDocument()
  })

  test('is a source in the list with its sections, not with pages', async () => {
    const documents = buildCitationModel({
      citations: [cited({ clause: '3.1' }), cited({ clause: '4', page: 5, number: 2, citationKey: 'Baubesprechung.md, p.5' })],
    })
    const user = userEvent.setup()
    render(<AnswerSourcesRow documents={documents} />)
    await user.hover(await screen.findByRole('button', { name: /Baubesprechung/ }))

    expect(await screen.findByText(/^Sec\.\s3\.1, 4$/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/pp?\.\s*\d/)
  })
})

describe('the quote of a Markdown page', () => {
  test('reads as plain words in the peek', () => {
    render(<CitationPeek citation={refOf(cited())} snippet={SNIPPET} />)
    const quote = document.querySelector('figure p')
    expect(quote?.textContent).toBe('Fristen\n\nGewerk · Bis\nStatik · 3. Mai')
  })

  test('reads as plain words on the source card, under the file’s name without a page', () => {
    const { container } = render(<CitationFace variant="card" signal="project" label="Baubesprechung" citation={{ ...refOf(cited()), document: { ...refOf(cited()).document, title: 'Bauherr' } }} />)
    expect(container.textContent).toContain('Statik · 3. Mai')
    expect(container.textContent).not.toMatch(/\*\*|\||\/app\/|p\.2/)
    expect(screen.getByText('Baubesprechung.md')).toBeInTheDocument()
  })

  test('stays as written for a file that is not Markdown', () => {
    render(<CitationPeek citation={refOf(cited({ fileName: 'Mail.txt' }))} snippet="** wichtig **" />)
    expect(screen.getByText('** wichtig **')).toBeInTheDocument()
  })
})

describe('a citation of an earlier version of a page', () => {
  const line = { version: { id: V2, number: 2 } }

  test('says a newer one exists, and both ways in open the current page at the passage', async () => {
    const documentId = 'bbbbbbbb-0000-4000-8000-0000000000b1'
    lifecycle.listVersions.mockResolvedValue(listing(documentId, version(V2, 2, 'superseded')))
    const onOpen = vi.fn()
    const user = userEvent.setup()
    render(<CitationPeek citation={refOf(cited({ line, storedDocumentId: documentId }))} snippet={SNIPPET} onOpen={onOpen} />)

    expect(await screen.findByText('Version v2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'v4 is current, open this version' }))
    await user.click(screen.getByRole('button', { name: 'Open at this passage' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
    expect(openCurrent).not.toHaveBeenCalled()
  })

  test('opens the current file by itself, from the project it lies in, where the cited one is a PDF, which opens the version it quoted', async () => {
    const documentId = 'bbbbbbbb-0000-4000-8000-0000000000b2'
    lifecycle.listVersions.mockResolvedValue(listing(documentId, version(V2, 2, 'superseded')))
    const onOpen = vi.fn()
    const user = userEvent.setup()
    const project = { id: 'dddddddd-0000-4000-8000-000000000001', name: 'Haus am Park', status: 'active' as const }
    render(<CitationPeek citation={refOf(cited({ line, storedDocumentId: documentId, fileName: 'Plan.pdf', project }))} onOpen={onOpen} />)

    await user.click(await screen.findByRole('button', { name: 'v4 is current, open this version' }))
    expect(openCurrent).toHaveBeenCalledWith({ id: documentId, filename: 'Plan.pdf' }, project.id)
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('keeps its note when it quoted a draft', async () => {
    const documentId = 'bbbbbbbb-0000-4000-8000-0000000000b3'
    lifecycle.listVersions.mockResolvedValue(listing(documentId, version(V2, 2, 'draft')))
    render(<CitationPeek citation={refOf(cited({ line, storedDocumentId: documentId }))} snippet={SNIPPET} />)

    expect(await screen.findByText('Version v2')).toBeInTheDocument()
    expect(document.querySelector('[data-citation-draft-version]')).toHaveTextContent('Draft, not signed off')
    expect(screen.queryByRole('button', { name: /is current/ })).toBeNull()
  })
})

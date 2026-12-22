import { render, screen, waitFor } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { DocumentVersionListResponse, DocumentVersionView } from '@/lib/documents/lifecycle-types'
import { buildCitationModel, type CitationRef } from '../lib/citations'
import type { CitationSource } from '../types'
import { CitationPeek } from './CitationPeek'

const lifecycle = vi.hoisted(() => ({ listVersions: vi.fn() }))

vi.mock('@/lib/documents/lifecycle-client', () => ({ documentLifecycleClient: lifecycle }))

vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: (s: unknown) => unknown) => {
    const state = { projectId: null }
    return selector ? selector(state) : state
  }),
}))

const DOCUMENT = 'bbbbbbbb-0000-4000-8000-00000000000b'
const UNREADABLE_NEWER = 'bbbbbbbb-0000-4000-8000-00000000000c'
const STILL_CURRENT = 'bbbbbbbb-0000-4000-8000-00000000000d'
const SPREADSHEET = 'bbbbbbbb-0000-4000-8000-00000000000e'
const DRAFTED = 'bbbbbbbb-0000-4000-8000-00000000000f'
const V2 = 'cccccccc-0000-4000-8000-000000000002'
const V3 = 'cccccccc-0000-4000-8000-000000000003'

const version = (
  id: string,
  versionNumber: number,
  state: DocumentVersionView['state'],
  bytesReadable = true,
  contentType = 'application/pdf'
) => ({ id, versionNumber, state, bytesReadable, contentType }) as DocumentVersionView

const listing = (current: DocumentVersionView, documentId = DOCUMENT): DocumentVersionListResponse => ({
  documentId,
  lifecycle: 'active',
  publishedVersionId: current.id,
  versions: [current, version(V2, 2, 'superseded')],
})

const citationWith = (overrides: Partial<CitationSource>, documentId = DOCUMENT): CitationRef => {
  const [document] = buildCitationModel({
    citations: [
      {
        id: 'c-1',
        content: '[KB] Plan.pdf, p.2',
        timestamp: new Date('2026-12-01T10:00:00Z'),
        citationKey: 'Plan.pdf, p.2',
        fileName: 'Plan.pdf',
        kind: 'project',
        page: 2,
        isCited: true,
        storedDocumentId: documentId,
        ...overrides,
      },
    ],
  })
  return { document: document!, locus: document!.loci[0] }
}

const PINNED = { line: { version: { id: V2, number: 2 } } }

beforeEach(() => {
  lifecycle.listVersions.mockReset()
})

describe('a citation of a version that is no longer current', () => {
  test('says which version it quoted and offers the current one', async () => {
    lifecycle.listVersions.mockResolvedValue(listing(version(V3, 3, 'published')))

    render(<CitationPeek citation={citationWith(PINNED)} />)

    expect(await screen.findByText('p. 2 · Version v2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'v3 is current, open this version' })).toHaveTextContent('v3 is current')
    expect(lifecycle.listVersions).toHaveBeenCalledWith(DOCUMENT)
  })

  test('says nothing when the reader may not open the newer version', async () => {
    lifecycle.listVersions.mockResolvedValue(listing(version(V3, 3, 'published', false), UNREADABLE_NEWER))

    render(<CitationPeek citation={citationWith(PINNED, UNREADABLE_NEWER)} />)

    await waitFor(() => expect(lifecycle.listVersions).toHaveBeenCalledWith(UNREADABLE_NEWER))
    expect(screen.queryByText(/Version v/)).not.toBeInTheDocument()
  })

  test('says so when the versions could not be read, instead of looking current', async () => {
    lifecycle.listVersions.mockRejectedValue(new Error('offline'))

    render(<CitationPeek citation={citationWith(PINNED, 'bbbbbbbb-0000-4000-8000-0000000000aa')} />)

    expect(await screen.findByText(/Could not check whether this version is still current/)).toBeInTheDocument()
  })

  test('says nothing while the quoted version is still the current one', async () => {
    const current = listing(version(V2, 2, 'published'), STILL_CURRENT)
    lifecycle.listVersions.mockResolvedValue({ ...current, versions: [version(V2, 2, 'published')] })

    render(<CitationPeek citation={citationWith(PINNED, STILL_CURRENT)} />)

    await waitFor(() => expect(lifecycle.listVersions).toHaveBeenCalledWith(STILL_CURRENT))
    expect(screen.queryByText(/Version v/)).not.toBeInTheDocument()
  })
})

describe('a citation of an older spreadsheet', () => {
  test('still says which version it quoted, though the file opens in the workspace viewer', async () => {
    const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    lifecycle.listVersions.mockResolvedValue({
      ...listing(version(V3, 3, 'published', true, xlsx), SPREADSHEET),
      versions: [version(V3, 3, 'published', true, xlsx), version(V2, 2, 'superseded', true, xlsx)],
    })

    render(<CitationPeek citation={citationWith({ ...PINNED, fileName: 'Kosten.xlsx' }, SPREADSHEET)} />)

    expect(await screen.findByText('p. 2 · Version v2')).toBeInTheDocument()
  })
})

describe('a citation of a draft not signed off', () => {
  test('says it quoted a draft, and offers nothing newer', async () => {
    lifecycle.listVersions.mockResolvedValue({
      ...listing(version(V3, 3, 'published'), DRAFTED),
      versions: [version(V3, 3, 'published'), version(V2, 2, 'draft', false)],
    })

    render(<CitationPeek citation={citationWith(PINNED, DRAFTED)} />)

    expect(await screen.findByText('p. 2 · Version v2')).toBeInTheDocument()
    expect(document.querySelector('[data-citation-draft-version]')).toHaveTextContent('Draft, not signed off')
    expect(screen.queryByText(/is current/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /is current, open this version/ })).not.toBeInTheDocument()
  })
})

describe('a citation of an older version of a file since replaced', () => {
  const REPLACED = 'bbbbbbbb-0000-4000-8000-000000000012'
  const REPLACED_DRAFT = 'bbbbbbbb-0000-4000-8000-000000000013'
  const replacement = { id: 'dddddddd-0000-4000-8000-000000000001', filename: 'Plan_Index_C.pdf' }

  test('names both, and offers only the file that replaced it', async () => {
    lifecycle.listVersions.mockResolvedValue(listing(version(V3, 3, 'published'), REPLACED))

    render(<CitationPeek citation={citationWith(PINNED, REPLACED)} supersededBy={replacement} />)

    expect(await screen.findByText('p. 2 · Version v2 · Older revision')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the current revision: Plan_Index_C.pdf' })).toHaveTextContent(
      'Current revision'
    )
    expect(screen.queryByText(/is current/)).not.toBeInTheDocument()
  })

  test('keeps the draft in the line though the chip opens the file that replaced it', async () => {
    lifecycle.listVersions.mockResolvedValue({
      ...listing(version(V3, 3, 'published'), REPLACED_DRAFT),
      versions: [version(V3, 3, 'published'), version(V2, 2, 'draft', false)],
    })

    render(<CitationPeek citation={citationWith(PINNED, REPLACED_DRAFT)} supersededBy={replacement} />)

    expect(await screen.findByText('p. 2 · Version v2 · Draft · Older revision')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the current revision: Plan_Index_C.pdf' })).toBeInTheDocument()
  })

  test('names the replacing file in the sheet, where no tooltip opens', async () => {
    lifecycle.listVersions.mockResolvedValue(listing(version(V3, 3, 'published'), REPLACED))

    render(<CitationPeek citation={citationWith(PINNED, REPLACED)} supersededBy={replacement} presentation="sheet" />)

    expect(await screen.findByText('Plan_Index_C.pdf')).toBeInTheDocument()
  })
})

describe('a passage found through the search, named by the hash it was read from', () => {
  const INDEXED_V2 = 'bbbbbbbb-0000-4000-8000-000000000010'
  const UNKNOWN_HASH = 'bbbbbbbb-0000-4000-8000-000000000011'
  const hashed = (id: string, versionNumber: number, state: DocumentVersionView['state']) => ({
    ...version(id, versionNumber, state),
    contentHash: `sha256:${versionNumber}`,
  })
  const v3Published = (documentId: string): DocumentVersionListResponse => ({
    documentId,
    lifecycle: 'active',
    publishedVersionId: V3,
    versions: [hashed(V3, 3, 'published'), hashed(V2, 2, 'superseded')],
  })

  test('says it quoted v2 when the hash is v2’s and v3 is published', async () => {
    lifecycle.listVersions.mockResolvedValue(v3Published(INDEXED_V2))

    render(<CitationPeek citation={citationWith({ line: { version: { content_hash: 'sha256:2' } } }, INDEXED_V2)} />)

    expect(await screen.findByText('p. 2 · Version v2')).toBeInTheDocument()
  })

  test('says nothing when no version has the hash', async () => {
    lifecycle.listVersions.mockResolvedValue(v3Published(UNKNOWN_HASH))

    render(<CitationPeek citation={citationWith({ line: { version: { content_hash: 'sha256:9' } } }, UNKNOWN_HASH)} />)

    await waitFor(() => expect(lifecycle.listVersions).toHaveBeenCalledWith(UNKNOWN_HASH))
    expect(screen.queryByText(/Version v/)).not.toBeInTheDocument()
  })
})

describe('a citation stored before versions were cited', () => {
  test('asks for no versions and shows the peek as before', () => {
    render(<CitationPeek citation={citationWith({})} />)

    expect(lifecycle.listVersions).not.toHaveBeenCalled()
    expect(screen.queryByText(/Version v/)).not.toBeInTheDocument()
  })
})

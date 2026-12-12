/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { RevisionRow } from './sheet-revisions-repository'

const mocks = vi.hoisted(() => ({
  listIssuedRevisions: vi.fn(),
  stampTitleBlock: vi.fn(),
  reconcileDocumentStatuses: vi.fn(),
  findTitleBlockPage: vi.fn(),
  readUploadedTitleBlock: vi.fn(),
}))

vi.mock('./sheet-revisions-repository', () => ({ listIssuedRevisions: mocks.listIssuedRevisions, stampTitleBlock: mocks.stampTitleBlock }))
vi.mock('./reconcile-status', () => ({ reconcileDocumentStatuses: mocks.reconcileDocumentStatuses }))
vi.mock('@/lib/sheets/repository', () => ({ findTitleBlockPage: mocks.findTitleBlockPage }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: async () => ({ userId: 'user_me' }) }))
vi.mock('./title-block-pdf', () => ({ readUploadedTitleBlock: mocks.readUploadedTitleBlock }))

const { currentTitleBlock, olderTitleBlockOf } = await import('./revision-title-block')

const session = { organizationId: 'org_1', userId: 'user_me' } as AuthorizedSession
const doc = { id: 'doc_1', publishedVersionId: 'v3' } as Document
const BOX = { x: 0.7, y: 0.8, w: 0.28, h: 0.18 }

const row = (overrides: Partial<RevisionRow> = {}): RevisionRow => ({
  id: 'v3',
  versionNumber: 3,
  state: 'published',
  createdBy: 'user_anna',
  createdAt: new Date('2026-11-27T10:00:00Z'),
  publishedAt: null,
  changeNote: null,
  contentHash: 'h3',
  titleBlockCode: 'C',
  titleBlockIssuedOn: '2026-11-27',
  ...overrides,
})

const file = new File(['%PDF'], 'A-102.pdf', { type: 'application/pdf' })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.listIssuedRevisions.mockResolvedValue([row()])
  mocks.findTitleBlockPage.mockResolvedValue({ page: 1, titleBlock: BOX, revisionIndex: 'C' })
  mocks.stampTitleBlock.mockResolvedValue(undefined)
})

describe('olderTitleBlockOf: the warning fires only for an older title block', () => {
  it('warns when the file reads B, issued 6 Nov, against Revision 3 (C, 27 Nov), reading the page and box of the sheet', async () => {
    mocks.readUploadedTitleBlock.mockResolvedValue({ code: 'B', issuedOn: '2026-11-06' })
    await expect(olderTitleBlockOf(session, doc, file)).resolves.toEqual({
      reason: 'older_title_block',
      file: { code: 'B', issuedOn: '2026-11-06' },
      current: { code: 'C', issuedOn: '2026-11-27', number: 3 },
    })
    expect(mocks.readUploadedTitleBlock).toHaveBeenCalledWith(file, { page: 1, box: BOX })
  })

  it('does not warn for a newer or the same title block', async () => {
    mocks.readUploadedTitleBlock.mockResolvedValue({ code: 'D', issuedOn: '2026-12-15' })
    await expect(olderTitleBlockOf(session, doc, file)).resolves.toBeNull()
    mocks.readUploadedTitleBlock.mockResolvedValue({ code: 'C', issuedOn: '2026-11-27' })
    await expect(olderTitleBlockOf(session, doc, file)).resolves.toBeNull()
  })

  it('does not warn when the file’s title block cannot be read', async () => {
    mocks.readUploadedTitleBlock.mockResolvedValue({ code: null, issuedOn: null })
    await expect(olderTitleBlockOf(session, doc, file)).resolves.toBeNull()
  })

  it('does not warn, nor read the file, when the current revision’s title block is unknown', async () => {
    mocks.listIssuedRevisions.mockResolvedValue([row({ titleBlockCode: null, titleBlockIssuedOn: null })])
    mocks.reconcileDocumentStatuses.mockResolvedValue([{ status: 'processing', contentHash: 'h3', revisionFacts: null }])
    await expect(olderTitleBlockOf(session, doc, file)).resolves.toBeNull()
    expect(mocks.readUploadedTitleBlock).not.toHaveBeenCalled()
  })
})

describe('currentTitleBlock', () => {
  it('keeps the live reading on the revision whose bytes it was read from', async () => {
    mocks.reconcileDocumentStatuses.mockResolvedValue([{ status: 'completed', contentHash: 'h3', revisionFacts: { revision: 'Index C', revisionDate: '2026-11-27' } }])
    const { reading, row: kept } = await currentTitleBlock(session, doc, [row({ titleBlockCode: null, titleBlockIssuedOn: null })])
    expect(reading).toEqual({ code: 'C', issuedOn: '2026-11-27' })
    expect(kept).toMatchObject({ titleBlockCode: 'C', titleBlockIssuedOn: '2026-11-27' })
    expect(mocks.stampTitleBlock).toHaveBeenCalledWith('org_1', 'v3', { code: 'C', issuedOn: '2026-11-27' })
  })

  it('does not keep a reading of other bytes than the revision’s', async () => {
    mocks.reconcileDocumentStatuses.mockResolvedValue([{ status: 'completed', contentHash: 'other', revisionFacts: { revision: 'C', revisionDate: '2026-11-27' } }])
    const { reading } = await currentTitleBlock(session, doc, [row({ titleBlockCode: null, titleBlockIssuedOn: null })])
    expect(reading.code).toBe('C')
    expect(mocks.stampTitleBlock).not.toHaveBeenCalled()
  })
})

import { describe, expect, it, vi } from 'vitest'

vi.mock('./lifecycle', () => ({ summarizeDocumentVersions: vi.fn(async () => new Map()) }))
vi.mock('./reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn(async (rows: unknown[]) => rows) }))
vi.mock('./revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/annotations/repository', () => ({ tallyLiveMarks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/assignments/service', () => ({ listAssignmentsWithoutAccessCheck: vi.fn(async () => ({})) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: vi.fn(() => false) }))
vi.mock('@/lib/base-knowledge/store/document-entries', () => ({ entryIdsForDocuments: vi.fn(async () => new Map()) }))
vi.mock('@/lib/mail-thread/document-threads', () => ({ mailThreadsOfDocuments: vi.fn(async () => new Map()) }))
vi.mock('@/lib/pages/shelf-facts', () => ({ pageFactsOf: vi.fn(async () => new Map()) }))
vi.mock('@/lib/sheets/drawn-documents', () => ({ documentsDrawnOnPageOne: vi.fn(async () => new Set(['drawing'])) }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { memberReader } from './document-reader'
import { deliveryOf } from './index-in-name'
import { toDocumentWireRows } from './list-projection'
import type { DocumentListRow } from './repository'
import { toListedDocuments } from './shelf-listing'

const session = { userId: 'user-anna', organizationId: 'org-mint' } as AuthorizedSession

const plan = (id: string) =>
  ({
    id,
    status: 'completed',
    authoredBy: 'user',
    filename: 'Plan_Index_B.pdf',
    contentHash: 'sha256:aa',
    screenedHash: 'sha256:aa',
    pageCount: 1,
    metadata: deliveryOf({ name: 'Plan_Index_B.pdf' }, 'sha256:aa'),
    revisionFacts: { revision: 'C' },
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }) as unknown as DocumentListRow

describe('toDocumentWireRows', () => {
  it('says the index of a file name its title block contradicts on a drawing, not on a letter, and keeps the record to itself', async () => {
    const listed = await toListedDocuments(session, [plan('drawing'), plan('letter')], memberReader('user-anna'))

    const [drawing, letter] = await toDocumentWireRows(session, listed)

    expect(drawing.revisionFacts).toEqual({ revision: 'C', fileNameSaysIndex: 'B' })
    expect(letter.revisionFacts).toEqual({ revision: 'C' })
    expect(drawing).not.toHaveProperty('arrivedNameIndex')
  })
})

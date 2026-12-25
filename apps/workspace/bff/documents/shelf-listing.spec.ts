/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn(async (rows: unknown[]) => rows) }))
vi.mock('./revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/annotations/repository', () => ({ tallyLiveMarks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/assignments/service', () => ({ listAssignmentsWithoutAccessCheck: vi.fn(async () => ({})) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: vi.fn(() => false) }))
vi.mock('@/lib/sheets/drawn-documents', () => ({ documentsDrawnOnPageOne: vi.fn(async () => new Set(['doc-1'])) }))

import { tallyLiveMarks } from '@/lib/annotations/repository'
import type { AuthorizedSession } from '@/lib/auth/types'
import { memberReader } from './document-reader'
import { deliveryOf } from './index-in-name'
import type { DocumentListRow } from './repository'
import { toListedDocuments } from './shelf-listing'

const session = { userId: 'user-anna', organizationId: 'org-1' } as AuthorizedSession

const row = (id: string): DocumentListRow =>
  ({
    id,
    projectId: 'proj-1',
    scope: 'project',
    filename: `${id}.pdf`,
    displayName: null,
    lifecycle: 'active',
    publishedVersionId: null,
    originPath: null,
    contentHash: null,
    createdBy: 'user-bernd',
    screeningOutcome: 'clean',
    screenedHash: null,
    fileSize: 1024,
    contentType: 'application/pdf',
    status: 'completed',
    authoredBy: 'user',
    collectionName: 'proj_abc',
    folderId: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    errorMessage: null,
    metadata: null,
  }) as DocumentListRow

beforeEach(() => {
  vi.clearAllMocks()
})

describe('toListedDocuments: the open Anmerkungen on each row', () => {
  it('counts the whole page in one call, for the reader the rows were read with', async () => {
    const reader = memberReader('user-anna')
    vi.mocked(tallyLiveMarks).mockResolvedValueOnce(new Map([['doc-1', { open: 2, proposed: 1, forYou: 1 }]]))

    const listed = await toListedDocuments(session, [row('doc-1'), row('doc-2')], reader)

    expect(tallyLiveMarks).toHaveBeenCalledTimes(1)
    expect(tallyLiveMarks).toHaveBeenCalledWith('org-1', ['doc-1', 'doc-2'], reader, 'user-anna')
    expect(listed.map((document) => [document.id, document.marks])).toEqual([
      ['doc-1', { open: 2, proposed: 1, forYou: 1 }],
      ['doc-2', null],
    ])
  })
})

describe('toListedDocuments: a file name that contradicts its title block', () => {
  it('says the name’s index on a drawing and not on a letter, without handing out what the row recorded', async () => {
    const named = (id: string) => ({
      ...row(id),
      filename: 'Plan_Index_B.pdf',
      contentHash: 'sha256:aa',
      screenedHash: 'sha256:aa',
      pageCount: 1,
      metadata: deliveryOf({ name: 'Plan_Index_B.pdf' }, 'sha256:aa'),
      revisionFacts: { revision: 'C' },
    })

    const [drawing, letter] = await toListedDocuments(session, [named('doc-1'), named('doc-2')], memberReader('user-anna'))

    expect(drawing.revisionFacts).toEqual({ revision: 'C', fileNameSaysIndex: 'B' })
    expect(letter.revisionFacts).toEqual({ revision: 'C' })
    expect(drawing).not.toHaveProperty('metadata')
  })
})

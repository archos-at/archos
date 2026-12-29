/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./access', () => ({ getAccessibleDocument: vi.fn(async () => ({})) }))
vi.mock('./reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn() }))
vi.mock('./document-reader', () => ({ hasPassedScreening: () => true }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ maySeeHeld: vi.fn(), shelfReaderFor: vi.fn() }))
vi.mock('./version-repository', () => ({
  findOpenVersion: vi.fn(async () => null),
  latestRoundOf: vi.fn(),
  listDocumentVersionSummaries: vi.fn(async () => []),
}))
vi.mock('@/lib/file-server/server-origin', () => ({ serverOriginOf: vi.fn(async () => ({ serverOrigin: null, serverLinked: false })) }))
vi.mock('@/lib/sheets/service', () => ({ countDrawingPages: vi.fn(async () => 0) }))
vi.mock('./shown-revision-links', () => ({ loadShownRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('./sheet-revisions-repository', () => ({ listIssuedRevisionStates: vi.fn(async () => []) }))
vi.mock('@/lib/drawing-reviews/changes-service', () => ({
  comparedRevision: vi.fn(async () => ({ status: null, current: [], changes: [], askAgainInSeconds: null })),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { makeDocument } from '@/test-utils/db-fixtures'
import { getDocumentStatus } from './document-details'
import { deliveryOf } from './index-in-name'
import { reconcileDocumentStatuses } from './reconcile-status'
import { countDrawingPages } from '@/lib/sheets/service'

describe('getDocumentStatus', () => {
  it.each([
    [1, { revision: 'C', fileNameSaysIndex: 'B' }],
    [0, { revision: 'C' }],
  ])('says the index of the arriving name only on a drawing: %i drawn pages', async (drawn, revisionFacts) => {
    vi.mocked(countDrawingPages).mockResolvedValue(drawn)
    const stored = makeDocument({
      filename: 'Plan_Index_B.pdf',
      contentHash: 'sha256:aa',
      metadata: deliveryOf({ name: 'Plan_Index_B.pdf' }, 'sha256:aa'),
    })
    const row = { ...stored, pageCount: 1, revisionFacts: { revision: 'C' } }
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([row])

    const status = await getDocumentStatus({ organizationId: 'org-1' } as AuthorizedSession, row.id)

    expect(status.revisionFacts).toEqual(revisionFacts)
  })
})

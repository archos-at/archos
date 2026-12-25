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
vi.mock('@/lib/sheets/service', () => ({ countDrawingPages: vi.fn(async () => 0) }))
vi.mock('./shown-revision-links', () => ({ loadShownRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('./sheet-revisions-repository', () => ({ listIssuedRevisionStates: vi.fn(async () => []) }))
vi.mock('@/lib/drawing-reviews/changes-service', () => ({
  comparedRevision: vi.fn(async () => ({ status: null, current: [], changes: [], askAgainInSeconds: null })),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { makeDocument } from '@/test-utils/db-fixtures'
import { getDocumentStatus } from './document-details'
import { deliveredAs } from './index-in-name'
import { reconcileDocumentStatuses } from './reconcile-status'

describe('getDocumentStatus', () => {
  it('says the index of the name the file arrived under where the title block prints another', async () => {
    const row = makeDocument({
      contentHash: 'sha256:aa',
      pageCount: 1,
      metadata: deliveredAs('Plan_Index_B.pdf', 'sha256:aa'),
      revisionFacts: { revision: 'C' },
    } as never)
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([row] as never)

    const status = await getDocumentStatus({ organizationId: 'org-1' } as AuthorizedSession, row.id)

    expect(status.revisionFacts).toEqual({ revision: 'C', fileNameSaysIndex: 'B' })
  })
})

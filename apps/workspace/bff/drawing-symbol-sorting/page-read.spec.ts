/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/workos/feature-flags', () => ({ isOrgFeatureEnabled: vi.fn() }))
vi.mock('./repository', () => ({ readSymbolSorting: vi.fn() }))

import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { symbolSortingOfPage } from './page-read'
import { readSymbolSorting } from './repository'

const TARGET = { documentId: 'doc_1', versionId: 'ver_1', page: 2 }
const SORTING = {
  kinds: [{ name: 'Steckdose', looks: 'a circle', role: 'counted' as const }],
  groups: [{ fingerprint: 'fp-a', nothing: 0.1, shares: { Steckdose: 0.9 } }],
}

describe('symbolSortingOfPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('hands the agent the stored sorting of the page of that version, as an internal read', async () => {
    vi.mocked(isOrgFeatureEnabled).mockResolvedValue(true)
    vi.mocked(readSymbolSorting).mockResolvedValue(SORTING)
    expect(await symbolSortingOfPage('org_1', TARGET)).toEqual(SORTING)
    expect(isOrgFeatureEnabled).toHaveBeenCalledWith('drawing-measure', 'org_1')
    expect(vi.mocked(readSymbolSorting).mock.calls[0]).toEqual([
      { organizationId: 'org_1', ...TARGET },
      { kind: 'internal', why: 'reloaded' },
    ])
  })

  it('answers null where nothing is stored', async () => {
    vi.mocked(isOrgFeatureEnabled).mockResolvedValue(true)
    vi.mocked(readSymbolSorting).mockResolvedValue(null)
    expect(await symbolSortingOfPage('org_1', TARGET)).toBeNull()
  })

  it('answers null, and reads nothing, where the organization does not hold the entitlement', async () => {
    vi.mocked(isOrgFeatureEnabled).mockResolvedValue(false)
    expect(await symbolSortingOfPage('org_1', TARGET)).toBeNull()
    expect(readSymbolSorting).not.toHaveBeenCalled()
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/declare-changed', () => ({ declareOrganization: vi.fn() }))
vi.mock('@/lib/documents/declare-repository', () => ({ listOrganizationsWithDocuments: vi.fn() }))

import { declareOrganization } from '@/lib/documents/declare-changed'
import { listOrganizationsWithDocuments } from '@/lib/documents/declare-repository'
import { reconcileDeclarations } from './vector-reconcile'

beforeEach(() => {
  vi.mocked(declareOrganization).mockReset()
  vi.mocked(listOrganizationsWithDocuments).mockReset()
})

describe('reconcileDeclarations', () => {
  it('declares every document of every organization that keeps one, from its rows', async () => {
    vi.mocked(listOrganizationsWithDocuments).mockResolvedValue(['org-1', 'org-2'])
    vi.mocked(declareOrganization).mockResolvedValueOnce(700).mockResolvedValueOnce(3)

    await expect(reconcileDeclarations()).resolves.toEqual({ organizations: 2, documents: 703, failures: [] })
    expect(vi.mocked(declareOrganization).mock.calls).toEqual([['org-1'], ['org-2']])
  })

  it('goes on to the next organization when the file service refuses one, and names it', async () => {
    vi.mocked(listOrganizationsWithDocuments).mockResolvedValue(['org-1', 'org-2'])
    vi.mocked(declareOrganization).mockRejectedValueOnce(new Error('files: 503')).mockResolvedValueOnce(4)

    await expect(reconcileDeclarations()).resolves.toEqual({
      organizations: 2,
      documents: 4,
      failures: [{ organizationId: 'org-1', error: 'files: 503' }],
    })
  })

  it('does nothing in a deployment without documents', async () => {
    vi.mocked(listOrganizationsWithDocuments).mockResolvedValue([])

    await expect(reconcileDeclarations()).resolves.toEqual({ organizations: 0, documents: 0, failures: [] })
    expect(declareOrganization).not.toHaveBeenCalled()
  })
})

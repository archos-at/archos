/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const findOrganizationInstructions = vi.fn()
const upsertOrganizationInstructions = vi.fn()
const deleteOrganizationInstructions = vi.fn()
vi.mock('./repository', () => ({
  findOrganizationInstructions: (...args: unknown[]) => findOrganizationInstructions(...args),
  upsertOrganizationInstructions: (...args: unknown[]) => upsertOrganizationInstructions(...args),
  deleteOrganizationInstructions: (...args: unknown[]) => deleteOrganizationInstructions(...args),
}))

const getCached = vi.fn()
const invalidateCached = vi.fn()
vi.mock('@/lib/cache', () => ({
  getCached: (...args: unknown[]) => getCached(...args),
  invalidateCached: (...args: unknown[]) => invalidateCached(...args),
}))

const recordAuditEvent = vi.fn()
vi.mock('@/lib/audit/service', () => ({
  recordAuditEvent: (...args: unknown[]) => recordAuditEvent(...args),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import {
  resolveOrgInstructions,
  saveOrgInstructions,
} from './service'

const SESSION = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'admin@example.test',
} as AuthorizedSession

const request = (): Request => new Request('http://localhost/api/organization/instructions')

const row = (instructions: string) => ({
  organizationId: 'org-1',
  instructions,
  updatedBy: 'user-1',
  updatedByEmail: 'admin@example.test',
  updatedAt: new Date('2026-01-01T00:00:00Z'),
})

beforeEach(() => {
  vi.clearAllMocks()
  getCached.mockImplementation(async (_key: string, _ttl: number, load: () => Promise<unknown>) =>
    load()
  )
  findOrganizationInstructions.mockResolvedValue(null)
  upsertOrganizationInstructions.mockImplementation(async (values: { instructions: string }) =>
    row(values.instructions)
  )
  deleteOrganizationInstructions.mockResolvedValue(undefined)
})

describe('saving', () => {
  it('stores the trimmed block and invalidates the turn path', async () => {
    const saved = await saveOrgInstructions(
      SESSION,
      { instructions: '  Lead with the verdict.  ' },
      request()
    )

    expect(upsertOrganizationInstructions).toHaveBeenCalledWith({
      organizationId: 'org-1',
      instructions: 'Lead with the verdict.',
      updatedBy: 'user-1',
      updatedByEmail: 'admin@example.test',
    })
    expect(saved.instructions).toBe('Lead with the verdict.')
    expect(invalidateCached).toHaveBeenCalledWith('orginstructions:org-1')
  })

  it('DELETES the row when the block is emptied, rather than storing nothing', async () => {
    const saved = await saveOrgInstructions(SESSION, { instructions: '   \n  ' }, request())

    expect(deleteOrganizationInstructions).toHaveBeenCalledWith('org-1')
    expect(upsertOrganizationInstructions).not.toHaveBeenCalled()
    expect(saved).toEqual({
      instructions: null,
      updatedBy: null,
      updatedByEmail: null,
      updatedAt: null,
    })
    expect(invalidateCached).toHaveBeenCalledWith('orginstructions:org-1')
  })
})

describe('the turn path', () => {
  it('reads the block through a cache key that names the organization', async () => {
    findOrganizationInstructions.mockResolvedValue(row('Assume Vienna.'))

    expect(await resolveOrgInstructions('org-1')).toBe('Assume Vienna.')
    expect(getCached).toHaveBeenCalledWith('orginstructions:org-1', expect.any(Number), expect.any(Function))
  })

  it('reads null with no organization at all (anonymous deployments) and asks nothing', async () => {
    expect(await resolveOrgInstructions(null)).toBeNull()
    expect(getCached).not.toHaveBeenCalled()
  })

  it('fails SOFT: a broken read costs the turn its preferences, not the turn', async () => {
    getCached.mockRejectedValue(new Error('cache and database both down'))
    await expect(resolveOrgInstructions('org-1')).resolves.toBeNull()
  })
})

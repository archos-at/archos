// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/organizations', () => ({ canManageOfficeShelf: vi.fn(() => true) }))

import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { OFFICE_SHELF, personalShelf } from './shelf'
import { requireShelfRead, requireShelfWrite } from './shelf-authz'

const owner = { organizationId: 'org-1', userId: 'u-owner' } as AuthorizedSession
const colleague = { organizationId: 'org-1', userId: 'u-colleague' } as AuthorizedSession

describe('a personal shelf is read and written by its owner alone (ADR-0193 rule 1)', () => {
  it('lets the owner read and write it', async () => {
    await expect(requireShelfRead(owner, personalShelf('u-owner'))).resolves.toBeUndefined()
    await expect(requireShelfWrite(owner, personalShelf('u-owner'))).resolves.toBeUndefined()
  })

  it('finds nothing for anyone else, even one who manages the office shelf', async () => {
    await expect(requireShelfRead(colleague, personalShelf('u-owner'))).rejects.toBeInstanceOf(NotFoundError)
    await expect(requireShelfWrite(colleague, personalShelf('u-owner'))).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('the office library is kept by who manages it, except its pages', () => {
  it('opens a write that concerns pages alone to a colleague, and no other', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(false)
    await expect(requireShelfWrite(colleague, OFFICE_SHELF, async () => true)).resolves.toBeUndefined()
    await expect(requireShelfWrite(colleague, OFFICE_SHELF, async () => false)).rejects.toBeInstanceOf(ForbiddenError)
    await expect(requireShelfWrite(colleague, OFFICE_SHELF)).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('never opens somebody else’s own shelf, page or not', async () => {
    await expect(requireShelfWrite(colleague, personalShelf('u-owner'), async () => true)).rejects.toBeInstanceOf(NotFoundError)
  })
})

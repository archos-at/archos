/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requireProjectAccess = vi.hoisted(() => vi.fn())
const findProjectInOrg = vi.hoisted(() => vi.fn())
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess }))
vi.mock('./repository', () => ({ findProjectInOrg }))

import { findOperation } from '@/lib/agent-api/catalog'
import type { AuthorizedSession } from '@/lib/auth/types'
import { makeProject } from '@/test-utils/db-fixtures'

const session = { userId: 'user_1', organizationId: 'org_1' } as AuthorizedSession
const check = findOperation('project-delete')!.checkBeforeAsking!
const asked = (confirmName: string) => check(session, { params: { id: 'p1' }, body: { confirmName } })

describe('a project named for deletion, checked before the person is asked', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findProjectInOrg.mockResolvedValue(makeProject({ id: 'p1', name: 'Halle 3' }))
  })

  it('is refused when the confirmation name is not its name, saying what it is called', async () => {
    await expect(asked('Halle 2')).rejects.toMatchObject({ status: 400, message: expect.stringContaining('"Halle 3", not "Halle 2"') })
  })

  it('is refused when the person may not manage it, before its name is read', async () => {
    requireProjectAccess.mockRejectedValueOnce(new Error('Forbidden'))
    await expect(asked('Halle 3')).rejects.toThrow('Forbidden')
    expect(findProjectInOrg).not.toHaveBeenCalled()
  })

  it('passes with the exact name', async () => {
    await expect(asked('Halle 3')).resolves.toMatchObject({ id: 'p1' })
  })
})

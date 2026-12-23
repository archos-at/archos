/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_tenant: unknown, run: () => unknown) => run() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))

import { findDocumentInOrg } from '@/lib/documents/repository'
import { ownDocumentNamed } from './own-document-named'
import type { AgentPrincipal } from './principal'

const ID = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const OWN = 'personal_org_1__user_me'

const client = { credential: 'person', session: { organizationId: 'org_1', userId: 'user_me' } } as AgentPrincipal
const mcp = { principal: client, door: 'mcp' as const }

const lies = (ownerUserId: string | null, collectionName: string) =>
  vi.mocked(findDocumentInOrg).mockResolvedValue({ ownerUserId, collectionName } as never)

beforeEach(() => vi.clearAllMocks())

describe('the person’s own document a call names', () => {
  it.each([ID, `${ID}@v3`, ` ${ID} `])('is found by its id: %s', async (named) => {
    lies('user_me', OWN)
    await expect(ownDocumentNamed(mcp, named)).resolves.toEqual({ collectionName: OWN })
    expect(vi.mocked(findDocumentInOrg).mock.calls[0]?.slice(0, 2)).toEqual([ID, 'org_1'])
  })

  it.each([
    ['a colleague’s', 'user_ina', 'personal_org_1__user_ina'],
    ['the office’s', null, 'office_org_1'],
  ])('is not %s', async (_whose, owner, collection) => {
    lies(owner, collection)
    await expect(ownDocumentNamed(mcp, ID)).resolves.toBeNull()
  })

  it.each(['Besprechung.md', '/drafts/a.docx', '', undefined])('is not looked for by a name: %s', async (named) => {
    await expect(ownDocumentNamed(mcp, named)).resolves.toBeNull()
    expect(findDocumentInOrg).not.toHaveBeenCalled()
  })

  it.each(['a2a', 'platform'] as const)('is not reached through the %s door', async (door) => {
    lies('user_me', OWN)
    await expect(ownDocumentNamed({ ...mcp, door }, ID)).resolves.toBeNull()
    expect(findDocumentInOrg).not.toHaveBeenCalled()
  })
})

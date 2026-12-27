/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const vault = {
  encrypt: vi.fn(async (plain: string, _context: object, bound: string) => Buffer.from(JSON.stringify([plain, bound])).toString('base64')),
  decrypt: vi.fn(async (sealed: string, bound: string) => {
    const [plain, boundTo] = JSON.parse(Buffer.from(sealed, 'base64').toString()) as [string, string]
    if (boundTo !== bound) throw new Error('not yours')
    return plain
  }),
}
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => ({ vault }) }))

import { seal, unseal } from './sealed'

describe('a sealed sign-in', () => {
  beforeEach(() => {
    vi.stubEnv('BYOK_LOCAL_KEK', Buffer.alloc(32, 7).toString('base64'))
    vi.stubEnv('BYOK_SECRET_BACKEND', 'local')
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each(['local', 'vault'])('opens only for the organization and holder it was sealed for (%s)', async (backend) => {
    vi.stubEnv('BYOK_SECRET_BACKEND', backend)
    const sealed = await seal('org_1', 'connector:1:user_1', 'token')
    expect(await unseal('org_1', 'connector:1:user_1', sealed)).toBe('token')
    await expect(unseal('org_1', 'connector:1:user_2', sealed)).rejects.toThrow()
    await expect(unseal('org_2', 'connector:1:user_1', sealed)).rejects.toThrow()
  })

  it('names the organization to the vault, whose key it is sealed under', async () => {
    vi.stubEnv('BYOK_SECRET_BACKEND', 'vault')
    await seal('org_1', 'holder', 'token')
    expect(vault.encrypt).toHaveBeenLastCalledWith('token', { organizationId: 'org_1' }, 'org_1:holder')
  })

  it('still opens what the other backend sealed', async () => {
    const sealed = await seal('org_1', 'holder', 'token')
    vi.stubEnv('BYOK_SECRET_BACKEND', 'vault')
    expect(await unseal('org_1', 'holder', sealed)).toBe('token')
  })
})

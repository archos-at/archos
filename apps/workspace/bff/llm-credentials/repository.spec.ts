/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const active = vi.hoisted(() => ({ current: null as unknown }))
const update = vi.hoisted(() => vi.fn())

vi.mock('@/lib/db', () => {
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (active.current ? [active.current] : []) }) }) }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        update(values)
        return { where: () => Object.assign(Promise.resolve([]), { returning: async () => [] }) }
      },
    }),
    insert: () => ({ values: (row: Record<string, unknown>) => ({ returning: async () => [row] }) }),
  }
  return { getDb: () => ({ update: tx.update, transaction: <T,>(work: (executor: typeof tx) => Promise<T>) => work(tx) }) }
})

import type { NewOrgLlmCredential } from '@/lib/db/schema/org-llm-credentials'
import { insertActiveCredential, revokeCredential } from './repository'

const REPLACEMENT: NewOrgLlmCredential = {
  id: 'cred-2',
  organizationId: 'org_1',
  provider: 'openrouter',
  label: 'Neu',
  secretBackend: 'local',
  encryptedKey: 'ciphertext-2',
  keyFingerprint: 'fp-2',
  keyHint: '…2222',
  createdBy: 'user_1',
}

describe('insertActiveCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    active.current = null
  })

  it('empties the ciphertext of the key it replaces, and still names it for the vault', async () => {
    active.current = { id: 'cred-1', organizationId: 'org_1', secretBackend: 'local', encryptedKey: 'ciphertext-1', status: 'active' }

    const { inserted, superseded } = await insertActiveCredential(REPLACEMENT, 'user_1')

    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: 'revoked', revokedBy: 'user_1', encryptedKey: null }),
    )
    expect(inserted).toMatchObject({ id: 'cred-2', status: 'active', encryptedKey: 'ciphertext-2' })
    expect(superseded).toMatchObject({ id: 'cred-1' })
  })

  it('erases the ciphertext of a key somebody revokes', async () => {
    await revokeCredential('org_1', 'cred-1', 'user_1')
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: 'revoked', revokedBy: 'user_1', encryptedKey: null }))
  })

  it('revokes nothing for the first key of an organization', async () => {
    expect((await insertActiveCredential(REPLACEMENT, 'user_1')).superseded).toBeNull()
    expect(update).not.toHaveBeenCalled()
  })
})

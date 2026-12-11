import { describe, expect, it, vi } from 'vitest'
import type { DbTransaction } from '@/lib/db/executor'
import { requireStillCurrent, VersionMovedError } from './version-guard'

function txWithCurrent(current: string | null) {
  const locks: string[] = []
  const chain = {
    select: () => chain,
    from: () => chain,
    where: () => chain,
    for: vi.fn(async (strength: string) => {
      locks.push(strength)
      return [{ current }]
    }),
  }
  return { tx: chain as unknown as DbTransaction, locks }
}

const WHERE = { organizationId: 'org_1', documentId: 'doc-1' }

describe('the Fassung a mark was read on, at the write', () => {
  it('lets the write through while it is still current, holding the document row against a publish', async () => {
    const { tx, locks } = txWithCurrent('v1')
    await expect(requireStillCurrent(tx, { ...WHERE, checkedVersionId: 'v1' })).resolves.toBeUndefined()
    expect(locks).toEqual(['share'])
  })

  it('refuses it once another Fassung is current', async () => {
    const { tx } = txWithCurrent('v2')
    await expect(requireStillCurrent(tx, { ...WHERE, checkedVersionId: 'v1' })).rejects.toBeInstanceOf(VersionMovedError)
  })
})

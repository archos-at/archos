/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))

import { declareDocuments } from '@/lib/files/declaration'
import { DECLARED_AT_ONCE, declareAll, declareOrLeaveToReconcile } from './declare-changed'

const ids = (count: number) => Array.from({ length: count }, (_, at) => `doc-${at}`)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('declareAll', () => {
  it('declares every document, at most DECLARED_AT_ONCE in one call', async () => {
    await declareAll('org-1', ids(DECLARED_AT_ONCE + 2))

    const sent = vi.mocked(declareDocuments).mock.calls.map(([organizationId, documentIds]) => [organizationId, documentIds.length])
    expect(sent).toEqual([
      ['org-1', DECLARED_AT_ONCE],
      ['org-1', 2],
    ])
  })

  it('asks the service nothing for no document', async () => {
    await declareAll('org-1', [])

    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('stops at the slice the service refused', async () => {
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))

    await expect(declareAll('org-1', ids(DECLARED_AT_ONCE + 2))).rejects.toThrow('files: 503')
    expect(declareDocuments).toHaveBeenCalledTimes(1)
  })
})

describe('declareOrLeaveToReconcile', () => {
  it('says the service was told', async () => {
    expect(await declareOrLeaveToReconcile('org-1', ['doc-1'], 'rename')).toBe(true)
  })

  it('says the service was not told, without failing the change the rows already hold', async () => {
    vi.mocked(declareDocuments).mockRejectedValue(new Error('files: 503'))

    expect(await declareOrLeaveToReconcile('org-1', ['doc-1'], 'rename')).toBe(false)
  })
})

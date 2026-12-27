/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const stagings = vi.hoisted(() => ({ listUploadLinksExpiredBefore: vi.fn(), deleteUploadLink: vi.fn() }))
const files = vi.hoisted(() => ({ forgetFile: vi.fn() }))

vi.mock('./upload-link-stagings', () => stagings)
vi.mock('@/lib/files/client', () => ({ files }))

import { UPLOAD_LINK_SWEEP_MARGIN_MS, sweepExpiredUploadLinks } from './upload-link-sweep'

const NOW = new Date(Date.UTC(2026, 11, 16, 12, 0, 0))
const link = (fileId: string, over: { stagedAt?: Date | null; filedAt?: Date | null } = {}) => ({
  fileId,
  organizationId: 'org_01',
  userId: 'user_01',
  size: 9,
  expiresAt: new Date(NOW.getTime() - UPLOAD_LINK_SWEEP_MARGIN_MS - 1),
  stagedAt: null,
  filedAt: null,
  createdAt: new Date(NOW.getTime() - UPLOAD_LINK_SWEEP_MARGIN_MS - 900_001),
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  stagings.deleteUploadLink.mockResolvedValue(undefined)
  files.forgetFile.mockResolvedValue(undefined)
})

describe('sweepExpiredUploadLinks', () => {
  it('asks only for links past their life plus the margin', async () => {
    stagings.listUploadLinksExpiredBefore.mockResolvedValueOnce([])
    await sweepExpiredUploadLinks(NOW)
    expect(stagings.listUploadLinksExpiredBefore).toHaveBeenCalledWith(new Date(NOW.getTime() - UPLOAD_LINK_SWEEP_MARGIN_MS), expect.any(Number))
  })

  it('forgets the staged copy of every expired link, then deletes its row', async () => {
    const staged = new Date(NOW.getTime() - 2 * UPLOAD_LINK_SWEEP_MARGIN_MS)
    stagings.listUploadLinksExpiredBefore.mockResolvedValueOnce([
      link('a', { stagedAt: staged }),
      link('b'),
      link('c', { stagedAt: staged, filedAt: staged }),
    ])
    expect(await sweepExpiredUploadLinks(NOW)).toEqual({ forgotten: 1, deleted: 3, failed: 0 })
    expect(files.forgetFile.mock.calls).toEqual([['org_01', 'a'], ['org_01', 'b'], ['org_01', 'c']])
    expect(stagings.deleteUploadLink.mock.calls).toEqual([['org_01', 'a'], ['org_01', 'b'], ['org_01', 'c']])
  })

  it('keeps the row of a copy it could not forget, for the next sweep', async () => {
    stagings.listUploadLinksExpiredBefore.mockResolvedValueOnce([link('a', { stagedAt: NOW }), link('b', { stagedAt: NOW })])
    files.forgetFile.mockRejectedValueOnce(new Error('file service unreachable'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await sweepExpiredUploadLinks(NOW)).toEqual({ forgotten: 1, deleted: 1, failed: 1 })
    expect(stagings.deleteUploadLink.mock.calls).toEqual([['org_01', 'b']])
    warn.mockRestore()
  })
})

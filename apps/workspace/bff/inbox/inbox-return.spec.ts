// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/events/bus', () => ({ publishToUser: vi.fn() }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn() }))
vi.mock('@/lib/push/enqueue', () => ({ enqueueInboxPushes: vi.fn() }))
vi.mock('./repository', () => ({ returnSnoozedItem: vi.fn() }))

import { publishToUser } from '@/lib/events/bus'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { enqueueInboxPushes } from '@/lib/push/enqueue'
import { enqueueInboxReturn, runInboxReturn } from './inbox-return'
import { returnSnoozedItem } from './repository'

const until = new Date('2026-12-23T07:00:00.000Z')
const payload = { itemId: 'i1', recipientUserId: 'u1', until: until.toISOString() }

beforeEach(() => vi.clearAllMocks())

describe('a postponed item', () => {
  it('has its return waiting for the moment the person picked', async () => {
    await enqueueInboxReturn({ organizationId: 'org-1', recipientUserId: 'u1', itemId: 'i1', until })
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'inbox_return', organizationId: 'org-1', payload, notBefore: until }))
  })

  it('comes back as new: pushed, and every open inbox reads again', async () => {
    const row = { id: 'i1' } as never
    vi.mocked(returnSnoozedItem).mockResolvedValue(row)
    await runInboxReturn('org-1', payload)
    expect(returnSnoozedItem).toHaveBeenCalledWith('org-1', 'u1', 'i1', until)
    expect(enqueueInboxPushes).toHaveBeenCalledWith([row])
    expect(publishToUser).toHaveBeenCalledWith('u1', { kind: 'inbox.changed', pending: -1 })
  })

  it('says nothing when it was postponed anew, brought back or finished meanwhile', async () => {
    vi.mocked(returnSnoozedItem).mockResolvedValue(null)
    await runInboxReturn('org-1', payload)
    expect(enqueueInboxPushes).not.toHaveBeenCalled()
    expect(publishToUser).not.toHaveBeenCalled()
  })
})

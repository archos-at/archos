/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const holders = vi.fn()
const raised = vi.fn()
const emit = vi.fn()
const settle = vi.fn()
vi.mock('@/lib/organizations/members-holding', () => ({ activeMembersHolding: (...args: unknown[]): unknown => holders(...args) }))
vi.mock('@/lib/inbox/repository', () => ({ findRaisedInboxGroupKeys: (...args: unknown[]): unknown => raised(...args) }))
vi.mock('@/lib/inbox/service', () => ({
  emitInboxItems: (rows: unknown[]): unknown => emit(rows),
  resolveInboxItemsAnchoredUnder: (input: unknown): unknown => settle(input),
}))
vi.mock('@/lib/auth/person', () => ({ resolvePerson: async () => ({ name: 'Clara Dritte', email: null, organizationName: null }) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, work: () => unknown) => work() }))

import { inboxGroupKey } from '@/lib/inbox/registry'
import { OUTDATED_NOTICE, OUTDATED_NOTICE_PERMISSION, tellOfOutdatedComputer } from './outdated-notice'
import { currentOffer } from './release-offer'
import type { CadUpdatePath } from './update-offer'

const offering = (url?: string): NodeJS.ProcessEnv => (url ? { CAD_INSTALLER_WINDOWS_URL: url } : {}) as unknown as NodeJS.ProcessEnv
const OFFER = offering('https://files.example.test/unsigned/setup-1.4.0.exe')
const DEVICE = { id: 'dev_7', organizationId: 'org_1', userId: 'user_clara', name: 'PLAN-07', model: null, platform: 'windows' }
const KEY = inboxGroupKey(OUTDATED_NOTICE, 'organization', 'org_1', 'dev_7:1.4.0')
const told = async (runs: string, env: NodeJS.ProcessEnv = OFFER, path: CadUpdatePath = 'tell') =>
  tellOfOutdatedComputer(DEVICE, runs, { offer: await currentOffer(env), path })

beforeEach(() => {
  holders.mockReset().mockResolvedValue(['user_anna', 'user_bert'])
  raised.mockReset().mockResolvedValue(new Set())
  emit.mockReset().mockImplementation(async (rows: unknown[]) => rows.length)
  settle.mockReset().mockResolvedValue(2)
})

describe('telling the office of a computer that runs an older version', () => {
  it('tells everyone who sees the office’s computers, from the computer’s own organization, and which version is new', async () => {
    expect(await told('1.3.2', OFFER)).toBe(2)
    expect(holders).toHaveBeenCalledWith('org_1', OUTDATED_NOTICE_PERMISSION)
    expect(raised).toHaveBeenCalledWith('org_1', [
      { recipientUserId: 'user_anna', groupKey: KEY },
      { recipientUserId: 'user_bert', groupKey: KEY },
    ])
    expect(emit.mock.calls[0][0]).toEqual(
      ['user_anna', 'user_bert'].map((recipientUserId) => ({
        organizationId: 'org_1',
        recipientUserId,
        type: OUTDATED_NOTICE,
        resourceType: 'organization',
        resourceId: 'org_1',
        anchorId: 'dev_7:1.4.0',
        actorUserId: null,
        groupKey: KEY,
        payload: { subject: 'PLAN-07 (Clara Dritte)', excerpt: null, related: '1.4.0' },
      }))
    )
  })

  it('says it once per computer and version, even to whoever read it and put it away', async () => {
    raised.mockResolvedValue(new Set([`user_anna\n${KEY}`]))
    expect(await told('1.3.2', OFFER)).toBe(1)
    expect(emit.mock.calls[0][0]).toEqual([expect.objectContaining({ recipientUserId: 'user_bert' })])
    raised.mockResolvedValue(new Set([`user_anna\n${KEY}`, `user_bert\n${KEY}`]))
    expect(await told('1.3.2', OFFER)).toBe(0)
    expect(emit).toHaveBeenCalledTimes(1)
  })

  it('tells of a computer that runs an older build of the release on offer, and names the build', async () => {
    expect(await told('1.4.0.56', offering('https://files.example.test/setup-1.4.0.57.exe'))).toBe(2)
    expect(emit.mock.calls[0][0][0]).toMatchObject({ anchorId: 'dev_7:1.4.0.57', payload: { related: '1.4.0.57' } })
  })

  it('tells again, as a new matter, when a newer version still comes out', async () => {
    await told('1.3.2', offering('https://files.example.test/setup-1.5.0.exe'))
    expect(emit.mock.calls[0][0][0]).toMatchObject({ anchorId: 'dev_7:1.5.0', payload: { related: '1.5.0' } })
  })

  it.each([
    ['runs the version on offer', '1.4.0', OFFER],
    ['runs a newer one than is on offer', '1.4.1', OFFER],
    ['runs the build on offer', '1.4.0.57', offering('https://files.example.test/setup-1.4.0.57.exe')],
  ])('tells nobody and settles what it told of this computer when the computer %s', async (_case, runs, env) => {
    expect(await told(runs, env)).toBe(0)
    expect(settle).toHaveBeenCalledWith({ organizationId: 'org_1', types: [OUTDATED_NOTICE], anchorPrefix: 'dev_7:' })
    expect(holders).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })

  it.each<[string, CadUpdatePath]>([
    ['takes the newer version by itself', 'itself'],
    ['has its IT say nothing of updates', 'silent'],
  ])('tells nobody of a computer that %s', async (_case, path) => {
    expect(await told('1.3.2', OFFER, path)).toBe(0)
    expect(holders).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })

  it('settles nothing while a newer version is on offer, nor where none is on offer for its system', async () => {
    await told('1.3.2', OFFER)
    await told('1.3.2', offering())
    expect(settle).not.toHaveBeenCalled()
  })
})

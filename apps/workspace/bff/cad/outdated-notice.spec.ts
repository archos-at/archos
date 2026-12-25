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

const OFFER = { CAD_INSTALLER_WINDOWS_URL: 'https://files.example.test/unsigned/setup-1.4.0.exe' } as unknown as NodeJS.ProcessEnv
const DEVICE = { id: 'dev_7', organizationId: 'org_1', userId: 'user_clara', name: 'PLAN-07', model: null, platform: 'windows' }
const KEY = inboxGroupKey(OUTDATED_NOTICE, 'organization', 'org_1', 'dev_7:1.4.0')
const told = async (runs: string) => tellOfOutdatedComputer(DEVICE, runs, { offer: await currentOffer(OFFER), path: 'tell' })

beforeEach(() => {
  holders.mockReset().mockResolvedValue(['user_anna', 'user_bert'])
  raised.mockReset().mockResolvedValue(new Set())
  emit.mockReset().mockImplementation(async (rows: unknown[]) => rows.length)
  settle.mockReset().mockResolvedValue(2)
})

describe('telling the office of a computer that runs an older version', () => {
  it('tells those of the computer’s own organization who see its computers, once per computer and version', async () => {
    expect(await told('1.3.2')).toBe(2)
    expect(holders).toHaveBeenCalledWith('org_1', OUTDATED_NOTICE_PERMISSION)
    expect(emit.mock.calls[0][0]).toMatchObject([{ organizationId: 'org_1', recipientUserId: 'user_anna' }, { organizationId: 'org_1', recipientUserId: 'user_bert' }])
    raised.mockResolvedValue(new Set([`user_anna\n${KEY}`, `user_bert\n${KEY}`]))
    expect(await told('1.3.2')).toBe(0)
  })

  it('tells nobody and settles what it told once the computer runs the version on offer', async () => {
    expect(await told('1.4.0')).toBe(0)
    expect(settle).toHaveBeenCalledWith({ organizationId: 'org_1', types: [OUTDATED_NOTICE], anchorPrefix: 'dev_7:' })
    expect(emit).not.toHaveBeenCalled()
  })
})

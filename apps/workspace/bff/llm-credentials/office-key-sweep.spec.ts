/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const workos = vi.hoisted(() => ({ listOrganizations: vi.fn(), getOrganization: vi.fn() }))
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => ({ organizations: workos }) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_scope: unknown, run: () => unknown) => run()) }))
vi.mock('./office-key', () => ({ resolveOfficeKey: vi.fn() }))
vi.mock('./service', () => ({ isOrgOnOwnKey: vi.fn(async () => false) }))
vi.mock('./office-key-limit', () => ({ officeKeyLimitUsd: vi.fn(async () => 250) }))
vi.mock('./office-key-repository', () => ({ listOfficeKeys: vi.fn(), bookedOnOurKeysUsd: vi.fn(async () => 11.5) }))
vi.mock('./office-key-events', () => ({
  announceModelBalance: vi.fn(),
  announceOfficeKeyProblem: vi.fn(),
  announceOfficeKeysChecked: vi.fn(),
  announceOfficeKeySnapshot: vi.fn(),
}))

import { resolveOfficeKey } from './office-key'
import { announceModelBalance, announceOfficeKeyProblem, announceOfficeKeysChecked, announceOfficeKeySnapshot } from './office-key-events'
import { bookedOnOurKeysUsd, listOfficeKeys } from './office-key-repository'
import { sweepOfficeKeys } from './office-key-sweep'
import { isOrgOnOwnKey } from './service'

const NOW = new Date('2027-01-20T10:00:00Z')
const openrouter = vi.fn<typeof fetch>()
let keys: object[] = []

const row = (organizationId: string, createdAt = '2026-12-28T00:00:00Z') => ({
  organizationId,
  openrouterHash: `hash-${organizationId}`,
  createdAt: new Date(createdAt),
})
const key = (organizationId: string, over: object = {}) => ({
  hash: `hash-${organizationId}`,
  disabled: false,
  limit: 250,
  usage_monthly: 12,
  name: `office ${organizationId}`,
  created_at: '2026-12-28T00:00:00Z',
  ...over,
})
const offices = (...ids: string[]) =>
  workos.listOrganizations.mockResolvedValue({ autoPagination: async () => ids.map((id) => ({ id })) })
const patches = () =>
  openrouter.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([url, init]) => [String(url).split('/keys/')[1], JSON.parse(String(init?.body))])

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('OPENROUTER_MANAGEMENT_KEY', 'sk-management')
  vi.stubEnv('OPENROUTER_BASE_URL', undefined)
  vi.stubEnv('OFFICE_MODEL_KEYS_FOR', 'all')
  vi.stubGlobal('fetch', openrouter)
  keys = [key('org_a')]
  offices('org_a')
  workos.getOrganization.mockRejectedValue(Object.assign(new Error('missing'), { status: 404 }))
  vi.mocked(listOfficeKeys).mockResolvedValue([row('org_a')])
  vi.mocked(resolveOfficeKey).mockResolvedValue({ apiKey: 'sk', keyFingerprint: 'fp' })
  openrouter.mockImplementation(async (url) =>
    Response.json(String(url).endsWith('/credits') ? { data: { total_credits: 400, total_usage: 380 } } : { data: keys }),
  )
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('sweepOfficeKeys', () => {
  it('asks nobody where the deployment manages no keys', async () => {
    vi.stubEnv('OPENROUTER_MANAGEMENT_KEY', '')
    await sweepOfficeKeys(NOW)
    expect(openrouter).not.toHaveBeenCalled()
  })

  it('creates a key for each office switched on that has none', async () => {
    vi.stubEnv('OFFICE_MODEL_KEYS_FOR', 'org_a,org_new')
    offices('org_a', 'org_new', 'org_later')
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ created: 1, failed: 0 })
    expect(vi.mocked(resolveOfficeKey).mock.calls).toEqual([['org_new']])
  })

  it('moves the limit of a key with the budget of its office, and leaves the others', async () => {
    offices('org_a', 'org_b')
    keys = [key('org_a', { limit: 100 }), key('org_b')]
    vi.mocked(listOfficeKeys).mockResolvedValue([row('org_a'), row('org_b')])
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ limited: 1 })
    expect(patches()).toEqual([['hash-org_a', { limit: 250, limit_reset: 'monthly' }]])
  })

  it('disables the key of a deleted office alone', async () => {
    keys = [key('org_a'), key('org_deleted')]
    vi.mocked(listOfficeKeys).mockResolvedValue([row('org_a'), row('org_deleted')])
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ disabled: 1 })
    expect(patches()).toEqual([['hash-org_deleted', { disabled: true }]])
  })

  it('keeps a key while WorkOS cannot say that its office is gone', async () => {
    keys = [key('org_a'), key('org_unlisted')]
    vi.mocked(listOfficeKeys).mockResolvedValue([row('org_a'), row('org_unlisted')])
    workos.getOrganization.mockRejectedValue(Object.assign(new Error('down'), { status: 503 }))
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ disabled: 0, failed: 1 })
    expect(patches()).toEqual([])
  })

  it('disables nothing when the directory knows none of the offices', async () => {
    offices('org_of_another_environment')
    keys = [key('org_a'), key('org_b')]
    vi.mocked(listOfficeKeys).mockResolvedValue([row('org_a'), row('org_b')])
    vi.stubEnv('OFFICE_MODEL_KEYS_FOR', '')
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ disabled: 0 })
    expect(patches()).toEqual([])
    expect(announceOfficeKeyProblem).toHaveBeenCalledWith('org_a', 'no_office_known')
  })

  it('disables the key of the only office that held one, and is quiet about it afterwards', async () => {
    offices('org_without_a_key')
    vi.stubEnv('OFFICE_MODEL_KEYS_FOR', 'org_a')
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ disabled: 1 })
    keys = [key('org_a', { disabled: true })]
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ disabled: 0, failed: 0 })
    expect(announceOfficeKeyProblem).not.toHaveBeenCalled()
  })

  it('leaves the key of an office taken off the list alone and compares nothing', async () => {
    vi.stubEnv('OFFICE_MODEL_KEYS_FOR', 'org_b')
    keys = [key('org_a', { disabled: true, limit: 1 })]
    await sweepOfficeKeys(NOW)
    expect(patches()).toEqual([])
    expect(announceOfficeKeyProblem).not.toHaveBeenCalled()
    expect(announceOfficeKeySnapshot).not.toHaveBeenCalled()
  })

  it('compares nothing for an office that pays on a key of its own', async () => {
    vi.mocked(isOrgOnOwnKey).mockResolvedValueOnce(true)
    await sweepOfficeKeys(NOW)
    expect(announceOfficeKeySnapshot).not.toHaveBeenCalled()
  })

  it('reports the balance also when WorkOS cannot be asked', async () => {
    workos.listOrganizations.mockRejectedValue(new Error('WorkOS down'))
    await expect(sweepOfficeKeys(NOW)).rejects.toThrow('WorkOS down')
    expect(announceModelBalance).toHaveBeenCalledWith(20)
    expect(announceOfficeKeysChecked).not.toHaveBeenCalled()
  })

  it('keeps the limits right where the management key may not read the balance', async () => {
    keys = [key('org_a', { limit: 100 })]
    openrouter.mockImplementation(async (url) =>
      String(url).endsWith('/credits') ? new Response(null, { status: 403 }) : Response.json({ data: keys }),
    )
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ limited: 1 })
    expect(announceModelBalance).not.toHaveBeenCalled()
    expect(announceOfficeKeysChecked).toHaveBeenCalledTimes(1)
  })

  it('lists the keys of the workspace the deployment names', async () => {
    vi.stubEnv('OPENROUTER_WORKSPACE_ID', 'workspace-1')
    await sweepOfficeKeys(NOW)
    expect(openrouter.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/keys?'))).toEqual([
      expect.stringContaining('&workspace_id=workspace-1'),
    ])
  })

  it('reports a key named after an office that no row holds, once it had time to be stored', async () => {
    const orphan = { hash: 'hash-orphan' }
    keys = [key('org_a'), key('org_a', orphan), key('org_b', { hash: 'hash-new', created_at: NOW.toISOString() })]
    await sweepOfficeKeys(NOW)
    expect(vi.mocked(announceOfficeKeyProblem).mock.calls).toEqual([['org_a', 'held_by_nobody']])
  })

  it.each([
    ['gone_at_openrouter', () => (keys = [])],
    ['disabled_at_openrouter', () => (keys = [key('org_a', { disabled: true })])],
  ])('reports %s and does not undo it', async (problem, arrange) => {
    arrange()
    await sweepOfficeKeys(NOW)
    expect(announceOfficeKeyProblem).toHaveBeenCalledWith('org_a', problem)
    expect(patches()).toEqual([])
  })

  it('goes on with the next office when one fails', async () => {
    offices('org_broken', 'org_new')
    vi.mocked(listOfficeKeys).mockResolvedValue([])
    vi.mocked(resolveOfficeKey).mockRejectedValueOnce(new Error('refused'))
    expect(await sweepOfficeKeys(NOW)).toMatchObject({ created: 1, failed: 1 })
  })

  it('sets what OpenRouter counted this month beside what the ledger booked, and the balance of the account', async () => {
    await sweepOfficeKeys(NOW)
    expect(announceOfficeKeySnapshot).toHaveBeenCalledWith('org_a', { limitUsd: 250, openrouterUsd: 12, ledgerUsd: 11.5 })
    expect(bookedOnOurKeysUsd).toHaveBeenCalledWith('org_a', new Date('2027-01-01T00:00:00Z'))
    expect(announceModelBalance).toHaveBeenCalledWith(20)
  })

  it('compares a key made during the month only from its first moment', async () => {
    vi.mocked(listOfficeKeys).mockResolvedValue([row('org_a', '2027-01-15T08:00:00Z')])
    await sweepOfficeKeys(NOW)
    expect(bookedOnOurKeysUsd).toHaveBeenCalledWith('org_a', new Date('2027-01-15T08:00:00Z'))
  })

  it('reads every page of keys', async () => {
    const many = Array.from({ length: 100 }, (_, index) => key(`org_${index}`, { name: 'someone else' }))
    openrouter.mockImplementation(async (url) => {
      if (String(url).endsWith('/credits')) return Response.json({ data: { total_credits: 1, total_usage: 0 } })
      return Response.json({ data: String(url).includes('offset=100') ? [key('org_a')] : many })
    })
    await sweepOfficeKeys(NOW)
    expect(announceOfficeKeySnapshot).toHaveBeenCalledTimes(1)
    expect(announceOfficeKeyProblem).not.toHaveBeenCalled()
  })
})

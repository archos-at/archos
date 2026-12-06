/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listUsers = vi.fn()
vi.mock('@/lib/workos/client', () => ({
  getWorkOS: () => ({ userManagement: { listUsers } }),
}))
const { assignInks } = vi.hoisted(() => ({ assignInks: vi.fn() }))
vi.mock('@/lib/person-inks/repository', () => ({ assignInks }))

import { loadOrganizationDirectory } from './directory'
import { setCacheStore } from '@/lib/cache'
import { MapCacheStore } from '@/test-utils/cache-store'

const ANNA = { id: 'u-anna', email: 'anna@example.com', firstName: 'Anna', lastName: 'Weber', createdAt: '2026-03-01T08:00:00Z' }
const BERT = { id: 'u-bert', email: 'bert@example.com', firstName: 'Bert', lastName: 'Huber', createdAt: '2025-11-20T08:00:00Z' }

function page(users: unknown[]) {
  return Promise.resolve({ autoPagination: () => Promise.resolve(users) })
}

describe('loadOrganizationDirectory', () => {
  let store: MapCacheStore

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    store = new MapCacheStore()
    setCacheStore(store)
    assignInks.mockImplementation(async (_organization: string, ids: string[]) => new Map(ids.map((id, ink) => [id, ink])))
  })

  it('does not cache a failed load: the next call reads WorkOS again', async () => {
    listUsers.mockReturnValueOnce(Promise.reject(new Error('workos 429')))
    listUsers.mockReturnValueOnce(page([ANNA]))

    expect((await loadOrganizationDirectory('org_1')).size).toBe(0)
    expect(store.map.size).toBe(0)

    const directory = await loadOrganizationDirectory('org_1')
    expect(directory.get('u-anna')?.name).toBe('Anna Weber')
    expect(listUsers).toHaveBeenCalledTimes(2)
  })

  it('caches a completed load', async () => {
    listUsers.mockReturnValue(page([ANNA]))

    await loadOrganizationDirectory('org_1')
    await loadOrganizationDirectory('org_1')

    expect(listUsers).toHaveBeenCalledTimes(1)
  })

  it('gives every member an ink in the order they joined, and carries it with them', async () => {
    listUsers.mockReturnValue(page([ANNA, BERT]))

    const directory = await loadOrganizationDirectory('org_1')

    expect(assignInks).toHaveBeenCalledWith('org_1', ['u-bert', 'u-anna'])
    expect(directory.get('u-bert')?.ink).toBe(0)
    expect(directory.get('u-anna')?.ink).toBe(1)
  })

  it('still names the office when the inks cannot be read, and draws them neutral', async () => {
    listUsers.mockReturnValue(page([ANNA]))
    assignInks.mockRejectedValue(new Error('database down'))

    const directory = await loadOrganizationDirectory('org_1')

    expect(directory.get('u-anna')).toMatchObject({ name: 'Anna Weber', ink: null })
  })
})

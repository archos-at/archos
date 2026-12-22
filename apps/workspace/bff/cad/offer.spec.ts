import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isSetupOffered } from './offer'

const world = vi.hoisted(() => ({ enabled: true, prefs: {} as Record<string, unknown>, devices: [] as unknown[], files: [{}] as unknown[] }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCadConnectorEnabled: () => world.enabled }))
vi.mock('@/lib/user-preferences/service', () => ({ getUserPreferences: () => Promise.resolve(world.prefs) }))
vi.mock('./ask', () => ({ personOf: () => ({}) }))
vi.mock('./device-repository', () => ({ listDevices: () => Promise.resolve(world.devices) }))
vi.mock('./installers', () => ({ listInstallers: () => world.files }))

describe('whether a person is offered the CAD program', () => {
  beforeEach(() => Object.assign(world, { enabled: true, prefs: {}, devices: [], files: [{}] }))

  it('is offered to a person who never heard of it', async () => {
    expect(await isSetupOffered({} as AuthorizedSession)).toBe(true)
  })

  it.each([
    ['the office does not have it', { enabled: false }],
    ['there is no file to hand out', { files: [] }],
    ['the person said no', { prefs: { cadOfferEndedAt: '2026-12-22T10:00:00Z' } }],
    ['a computer is connected', { devices: [{}] }],
  ])('is not offered when %s', async (_, over) => {
    Object.assign(world, over)
    expect(await isSetupOffered({} as AuthorizedSession)).toBe(false)
  })
})

/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SESSION = vi.hoisted(() => ({
  userId: 'user_1',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  email: 'anna@example.test',
  name: 'Anna Berger',
  role: 'member',
  permissions: [] as string[],
  featureFlags: [] as string[] | null,
}))

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => SESSION) }))

const search = vi.hoisted(() => ({
  searchSites: vi.fn(async (_session: unknown, _typed: string, _now?: Date, _options?: { widely?: boolean; signal?: AbortSignal }) => ({ register: true, attribution: 'BEV', suggestions: [] })),
}))
vi.mock('@/lib/site-resolution/search', () => search)

import { GET } from './route'

const ask = (q: string) => GET(new Request(`https://grid.test/api/sites/search?q=${encodeURIComponent(q)}`))

beforeEach(() => {
  vi.stubEnv('REQUIRE_AUTH', 'true')
  search.searchSites.mockClear()
})
afterEach(() => vi.unstubAllEnvs())

describe('GET /api/sites/search', () => {
  it('answers 403 with the flag off and never searches', async () => {
    SESSION.featureFlags = []
    const response = await ask('Haupt')
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: 'feature_disabled', feature: 'site-resolution' })
    expect(search.searchSites).not.toHaveBeenCalled()
  })

  it.each([
    [['site-resolution'], false],
    [['site-resolution', 'project-setup-window'], true],
  ])('with the flags %s it searches the text typed so far, widely: %s', async (flags, widely) => {
    SESSION.featureFlags = flags
    const response = await ask('Hauptplatz 1 Leoben')
    expect(response.status).toBe(200)
    expect(search.searchSites).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org_1' }), 'Hauptplatz 1 Leoben', expect.any(Date), { widely, signal: expect.any(AbortSignal) })
  })

  it('refuses fewer than three characters', async () => {
    SESSION.featureFlags = ['site-resolution']
    expect((await ask('Ha')).status).toBe(400)
    expect(search.searchSites).not.toHaveBeenCalled()
  })
})

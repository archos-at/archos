/**
 * @vitest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ getCached: vi.fn(), invalidateCached: vi.fn() }))
vi.mock('@/lib/workos/client', () => ({ getWorkOS: vi.fn() }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_settings_${Date.now()}`

describe.skipIf(!url)('settings of one office saved at the same time', () => {
  let service: typeof import('./service')

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    service = await import('./service')
  })

  afterAll(async () => {
    await (await import('@/lib/db')).closeDb()
  })

  it('keeps every one of them, and the name beside them', async () => {
    const { updateOrgSettings, writeDedicatedOrgSetting } = service
    await updateOrgSettings(ORG, { displayName: 'Büro Nord', defaultLocale: 'de', settings: { chatEffort: 'low' } })

    await Promise.all([
      writeDedicatedOrgSetting(ORG, 'zdrOnly', true),
      writeDedicatedOrgSetting(ORG, 'webSearchEnabled', false),
      updateOrgSettings(ORG, { settings: { chatEffort: 'high' } }),
      updateOrgSettings(ORG, { defaultLocale: 'en' }),
    ])

    expect(await service.getOrgSettings(ORG)).toEqual({
      displayName: 'Büro Nord',
      defaultLocale: 'en',
      homeCountry: null,
      settings: { chatEffort: 'high', zdrOnly: true, webSearchEnabled: false },
    })
  })

  it('writes the row of an office that has none', async () => {
    const saved = await service.updateOrgSettings(`${ORG}_new`, { settings: { chatEffort: 'low' } })
    expect(saved).toEqual({ displayName: null, defaultLocale: null, homeCountry: null, settings: { chatEffort: 'low' } })
  })
})

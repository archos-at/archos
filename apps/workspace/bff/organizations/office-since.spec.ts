import { describe, expect, it, vi } from 'vitest'

vi.mock('./time-zone', () => ({ officeTimeZone: vi.fn(async (organizationId: string) => (organizationId === 'org_far' ? 'Pacific/Kiritimati' : 'Europe/Vienna')) }))

import { officeSince } from './office-since'

const NOW = new Date('2026-10-17T12:00:00Z')

describe('officeSince', () => {
  it('counts days back from the office’s own today and keeps an explicit day', async () => {
    expect(await officeSince('org_near', '-7d', NOW)).toEqual({ day: '2026-10-10', timeZone: 'Europe/Vienna' })
    expect(await officeSince('org_far', '-7d', NOW)).toEqual({ day: '2026-10-11', timeZone: 'Pacific/Kiritimati' })
    expect(await officeSince('org_far', '2026-10-01', NOW)).toEqual({ day: '2026-10-01', timeZone: 'Pacific/Kiritimati' })
  })

  it('sets no bound when none is asked for', async () => {
    expect(await officeSince('org_near', undefined, NOW)).toBeNull()
  })
})

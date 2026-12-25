/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const isOwner = { value: false }

vi.mock('@/lib/auth/session', () => ({
  getUserSession: vi.fn().mockResolvedValue({ userId: 'user_1', organizationId: 'org_1' }),
}))

vi.mock('@/lib/authz/platform', () => {
  class PlatformAccessDeniedError extends Error {
    readonly status = 403
  }
  return {
    PlatformAccessDeniedError,
    requirePlatformPermission: vi.fn().mockImplementation(async () => {
      if (!isOwner.value) throw new PlatformAccessDeniedError()
    }),
  }
})

vi.mock('@/lib/citations/service', () => ({
  getCitationExport: vi.fn().mockResolvedValue({
    schema: 'grid.citation-health.export/v1',
    generatedAt: '2026-07-28T12:00:00.000Z',
    scope: { from: '2026-06-29', to: '2026-07-28', organizationIds: [], projectIds: [] },
    windowDays: 30,
    windowStart: '2026-06-29T00:00:00.000Z',
    windowEnd: '2026-07-29T00:00:00.000Z',
    truncated: false,
    glossary: { answer_ungrounded: 'explained' },
    summary: { turns: 10, findings: [] },
    turns: [{ turnId: 'turn_1', problems: [{ kind: 'citations_removed' }] }],
  }),
}))

import { GET } from './route'
import { getCitationExport } from '@/lib/citations/service'

const request = (url = 'http://localhost/api/platform/citation-health/export'): Request =>
  new Request(url)

describe('GET /api/platform/citation-health/export', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isOwner.value = false
  })

  it('names the file after the scope range, not the day it was generated', async () => {
    isOwner.value = true
    vi.mocked(getCitationExport).mockResolvedValueOnce({
      scope: { from: '2026-09-01', to: '2026-09-30', organizationIds: ['org_1'], projectIds: [] },
      turns: [],
    } as never)
    const res = await GET(request())
    expect(res.headers.get('Content-Disposition')).toBe(
      'attachment; filename="citation-health-2026-09-01-to-2026-09-30.json"'
    )
  })

  it('passes the same scope as the dashboard through to the export', async () => {
    isOwner.value = true
    await GET(
      request(
        'http://localhost/api/platform/citation-health/export?from=2026-09-01&to=2026-09-30&org=org_2&project=1f0c4b7e-6a52-4d8e-9b3a-2c5d7e8f9a01&project=2a1d5c8f-7b63-4e9f-8c4b-3d6e8f9a0b12'
      )
    )
    expect(getCitationExport).toHaveBeenLastCalledWith({
      from: '2026-09-01',
      to: '2026-09-30',
      organizationIds: ['org_2'],
      projectIds: ['1f0c4b7e-6a52-4d8e-9b3a-2c5d7e8f9a01', '2a1d5c8f-7b63-4e9f-8c4b-3d6e8f9a0b12'],
    })
  })
})

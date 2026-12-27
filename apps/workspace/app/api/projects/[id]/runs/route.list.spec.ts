/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    email: 'p@example.test',
    role: 'admin',
  }),
}))

vi.mock('@/lib/authz/feature-flags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/feature-flags')>()),
  requireAutomationEnabled: vi.fn().mockReturnValue(null),
  requireFeature: vi.fn().mockReturnValue(null),
}))

vi.mock('@/lib/tasks/service', () => ({
  listTaskRunViews: vi.fn(),
}))

vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: vi.fn(async () => 'Europe/Vienna') }))

import { FEATURE_FLAGS, requireAutomationEnabled, requireFeature } from '@/lib/authz/feature-flags'
import { listTaskRunViews } from '@/lib/tasks/service'
import { GET } from './route'

const PROJECT = '11111111-1111-4111-8111-111111111111'
const TASK = '22222222-2222-4222-8222-222222222222'

const get = (query = '') =>
  GET(new NextRequest(`https://grid.test/api/projects/${PROJECT}/runs${query}`), {
    params: Promise.resolve({ id: PROJECT }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listTaskRunViews).mockResolvedValue({ runs: [], nextCursor: null })
})

describe('GET /api/projects/[id]/runs', () => {
  it('passes the task, status, review filters and the cursor through, parsed', async () => {
    await get(`?taskId=${TASK}&status=failed&review=none&limit=25&cursor=abc`)

    expect(listTaskRunViews).toHaveBeenCalledWith(expect.anything(), PROJECT, {
      limit: 25,
      cursor: 'abc',
      taskId: TASK,
      status: 'failed',
      review: 'none',
      since: null,
    })
  })

  it('reads the runs since a day of the office', async () => {
    await get('?since=2026-10-01')

    expect(listTaskRunViews).toHaveBeenCalledWith(expect.anything(), PROJECT, { limit: 50, since: { day: '2026-10-01', timeZone: 'Europe/Vienna' } })
  })

  it('refuses a status outside the run vocabulary, a limit past the ceiling and an offset-era id', async () => {
    expect((await get('?status=submitted')).status).toBe(400)
    expect((await get('?limit=500')).status).toBe(400)
    expect((await get('?taskId=not-a-uuid')).status).toBe(400)
    expect(listTaskRunViews).not.toHaveBeenCalled()
  })

  it('reads no task history while task automation is off, a single task’s included', async () => {
    vi.mocked(requireAutomationEnabled).mockReturnValue(
      Response.json({ error: 'feature-disabled' }, { status: 403 }),
    )

    expect((await get(`?taskId=${TASK}`)).status).toBe(403)
    expect((await get()).status).toBe(403)
  })

  it('lists the deep-research runs under the deep-research entitlement, not the task gates', async () => {
    vi.mocked(requireAutomationEnabled).mockReturnValue(
      Response.json({ error: 'feature-disabled' }, { status: 403 }),
    )

    expect((await get('?kind=deep-research')).status).toBe(200)
    expect(requireFeature).toHaveBeenCalledWith(expect.anything(), FEATURE_FLAGS.deepResearch)
    expect(listTaskRunViews).toHaveBeenCalledWith(expect.anything(), PROJECT, { limit: 50, kind: 'deep-research', since: null })
  })

  it('answers 403 for deep-research runs where the organization has no deep research', async () => {
    vi.mocked(requireFeature).mockReturnValue(Response.json({ code: 'feature_disabled' }, { status: 403 }) as never)

    expect((await get('?kind=deep-research')).status).toBe(403)
    expect(listTaskRunViews).not.toHaveBeenCalled()
  })
})

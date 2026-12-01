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
  requireSkillsEnabled: vi.fn().mockReturnValue(null),
  requireTaskAutomationEnabled: vi.fn().mockReturnValue(null),
  requireFeature: vi.fn().mockReturnValue(null),
}))

vi.mock('@/lib/tasks/service', () => ({
  listTaskRunViews: vi.fn(),
}))

import { FEATURE_FLAGS, requireFeature, requireTaskAutomationEnabled } from '@/lib/authz/feature-flags'
import { listTaskRunViews } from '@/lib/tasks/service'
import * as route from './route'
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
  it('answers { runs, nextCursor } with the default page of 50', async () => {
    const response = await get()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ runs: [], nextCursor: null })
    expect(listTaskRunViews).toHaveBeenCalledWith(expect.anything(), PROJECT, { limit: 50 })
  })

  it('passes the task, status, review filters and the cursor through, parsed', async () => {
    await get(`?taskId=${TASK}&status=failed&review=none&limit=25&cursor=abc`)

    expect(listTaskRunViews).toHaveBeenCalledWith(expect.anything(), PROJECT, {
      limit: 25,
      cursor: 'abc',
      taskId: TASK,
      status: 'failed',
      review: 'none',
    })
  })

  it('refuses a status outside the run vocabulary, a limit past the ceiling and an offset-era id', async () => {
    expect((await get('?status=submitted')).status).toBe(400)
    expect((await get('?limit=500')).status).toBe(400)
    expect((await get('?taskId=not-a-uuid')).status).toBe(400)
    expect(listTaskRunViews).not.toHaveBeenCalled()
  })

  it('reads one task’s history without the task-automation gate, as the schedule drawer always did', async () => {
    vi.mocked(requireTaskAutomationEnabled).mockReturnValue(
      Response.json({ error: 'feature-disabled' }, { status: 403 }),
    )

    expect((await get(`?taskId=${TASK}`)).status).toBe(200)
    expect((await get()).status).toBe(403)
  })

  it('lists the deep-research runs under the deep-research entitlement, not the task gates', async () => {
    vi.mocked(requireTaskAutomationEnabled).mockReturnValue(
      Response.json({ error: 'feature-disabled' }, { status: 403 }),
    )

    expect((await get('?kind=deep-research')).status).toBe(200)
    expect(requireFeature).toHaveBeenCalledWith(expect.anything(), FEATURE_FLAGS.deepResearch)
    expect(listTaskRunViews).toHaveBeenCalledWith(expect.anything(), PROJECT, { limit: 50, kind: 'deep-research' })
  })

  it('answers 403 for deep-research runs where the organization has no deep research', async () => {
    vi.mocked(requireFeature).mockReturnValue(Response.json({ code: 'feature_disabled' }, { status: 403 }) as never)

    expect((await get('?kind=deep-research')).status).toBe(403)
    expect(listTaskRunViews).not.toHaveBeenCalled()
  })

  it('no longer starts a run: the route has no POST', () => {
    expect('POST' in route).toBe(false)
  })

  it('refuses a kind outside the task vocabulary', async () => {
    expect((await get('?kind=project_intake')).status).toBe(400)
  })
})

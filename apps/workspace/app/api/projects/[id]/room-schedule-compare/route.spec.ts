/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@example.com',
    role: 'admin',
  }),
}))

vi.mock('@/lib/documents/room-schedule-compare-service', () => ({ compareRoomSchedule: vi.fn() }))

import { compareRoomSchedule } from '@/lib/documents/room-schedule-compare-service'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { POST } from './route'

const PLAN = '2f1c6e0e-4f0a-4c53-9a3e-0f2b7d8f6a11'
const LIST = '7b0d7f58-5a1e-4b8e-9d0c-3c1f2a4b5c6d'

const call = (body: unknown) =>
  POST(
    new Request('https://app.test/api/projects/proj-1/room-schedule-compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id: 'proj-1' }) }
  )

describe('POST /api/projects/[id]/room-schedule-compare', () => {
  beforeEach(() => vi.clearAllMocks())

  it('hands the plans, their pages and the schedule to the service and answers its comparison', async () => {
    vi.mocked(compareRoomSchedule).mockResolvedValue({ counts: { matches: 1 } } as never)

    const response = await call({ plans: [{ documentId: PLAN, pages: [2] }], scheduleId: LIST })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ counts: { matches: 1 } })
    expect(compareRoomSchedule).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), 'proj-1', {
      plans: [{ documentId: PLAN, pages: [2] }],
      scheduleId: LIST,
    })
  })

  it.each([
    ['no plan', { plans: [], scheduleId: LIST }],
    ['no schedule', { plans: [{ documentId: PLAN }] }],
    ['a plan id that is no uuid', { plans: [{ documentId: 'Grundriss.pdf' }], scheduleId: LIST }],
    ['page 0', { plans: [{ documentId: PLAN, pages: [0] }], scheduleId: LIST }],
    ['an unknown field', { plans: [{ documentId: PLAN }], scheduleId: LIST, tolerance: 1 }],
  ])('rejects %s without calling the service', async (_name, body) => {
    expect((await call(body)).status).toBe(400)
    expect(compareRoomSchedule).not.toHaveBeenCalled()
  })

  it('passes the service refusals on: 404 for a file not seen, 422 for a restricted folder', async () => {
    vi.mocked(compareRoomSchedule).mockRejectedValueOnce(new NotFoundError())
    expect((await call({ plans: [{ documentId: PLAN }], scheduleId: LIST })).status).toBe(404)

    vi.mocked(compareRoomSchedule).mockRejectedValueOnce(new UnprocessableError('x', { reason: 'restricted_folder' }))
    expect((await call({ plans: [{ documentId: PLAN }], scheduleId: LIST })).status).toBe(422)
  })
})

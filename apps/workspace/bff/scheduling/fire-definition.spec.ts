/**
 * @vitest-environment node
 *
 * The schedule repair after a cutover: every definition the scan returns gets
 * its scheduled run, inside its own organization, in batches large enough that
 * an installation's schedules are covered in a run or two. The scan's SQL is
 * `repository.integration.spec.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskDefinition } from '@/lib/db/schema/task-model'


const findDefinitionsToRepair = vi.fn<(grace: number, limit: number) => Promise<TaskDefinition[]>>()
vi.mock('./repository', () => ({
  findDefinitionsToRepair: (grace: number, limit: number) => findDefinitionsToRepair(grace, limit),
  advanceDueDefinition: vi.fn(),
  postponeDefinition: vi.fn(),
  claimStartsCutShort: vi.fn(async () => []),
  dropStart: vi.fn(),
}))
const syncScheduledRun = vi.fn(async (_definition: TaskDefinition, _now: Date, _waiting?: unknown) => undefined)
vi.mock('./scheduled-runs', () => ({ syncScheduledRun: (...sync: Parameters<typeof syncScheduledRun>) => syncScheduledRun(...sync), finishStartSoon: vi.fn() }))
const requireFireableNow = vi.fn(async () => undefined)
const { RunPostponedError } = vi.hoisted(() => ({
  RunPostponedError: class extends Error {
    constructor(readonly until: Date) {
      super('waits')
    }
  },
}))
vi.mock('@/lib/jobs/service', () => ({ fireScheduledJob: vi.fn(async () => ({ fired: true })), requireFireableNow: () => requireFireableNow(), recordStartedRun: vi.fn(), RunPostponedError }))
vi.mock('@/lib/jobs/backend-client', () => ({ fetchBackendJobOutcome: vi.fn() }))
const tenants: string[] = []
vi.mock('@/lib/db/tenant-context', () => ({
  withTenant: async <T,>(tenant: { organizationId: string }, fn: () => Promise<T>) => {
    tenants.push(tenant.organizationId)
    return fn()
  },
}))
vi.mock('./log', () => ({ report: vi.fn() }))

type Advance = typeof import('./repository').advanceDueDefinition
const takes = (row: TaskDefinition): Advance => async (_id, _organizationId, _dueAt, _advance, starting) => ({ definition: { ...row, startingRun: starting(row) }, fire: true })

const definition = (id: string, organizationId: string) => ({ id, organizationId, enabled: true, nextRunAt: new Date(), scheduledRunId: null }) as unknown as TaskDefinition

beforeEach(() => {
  findDefinitionsToRepair.mockReset()
  syncScheduledRun.mockClear()
  tenants.length = 0
})

describe('the schedule repair', () => {
  it('schedules every definition the scan finds, each inside its own organization', async () => {
    const { repairSchedules } = await import('./fire-definition')
    findDefinitionsToRepair.mockResolvedValueOnce([definition('d-1', 'org-a'), definition('d-2', 'org-b')])
    const now = new Date('2026-11-03T08:00:00Z')

    expect(await repairSchedules(now)).toBe(2)

    expect(syncScheduledRun.mock.calls.map(([d, at]) => [d.id, at])).toEqual([
      ['d-1', now],
      ['d-2', now],
    ])
    expect(tenants).toEqual(['org-a', 'org-b'])
  })

  it('scans with the grace for overdue rows and a batch that drains a cutover in a run or two', async () => {
    const { repairSchedules, REPAIR_GRACE_MINUTES, REPAIR_BATCH } = await import('./fire-definition')
    findDefinitionsToRepair.mockResolvedValueOnce([])

    expect(await repairSchedules()).toBe(0)

    expect(findDefinitionsToRepair).toHaveBeenCalledWith(REPAIR_GRACE_MINUTES, REPAIR_BATCH)
    expect(REPAIR_BATCH).toBeGreaterThanOrEqual(500)
    expect(syncScheduledRun).not.toHaveBeenCalled()
  })
})

describe('a task that comes due while WorkOS does not answer', () => {
  it('keeps its due time, so the repair sweep fires it later', async () => {
    const { fireTaskDefinition } = await import('./fire-definition')
    const { advanceDueDefinition } = await import('./repository')
    requireFireableNow.mockRejectedValueOnce(new Error('WorkOS unavailable'))

    await expect(
      fireTaskDefinition({ definition_id: 'd-1', organization_id: 'org-a', due_at: '2026-11-03T08:00:00Z' }),
    ).rejects.toThrow('WorkOS unavailable')

    expect(advanceDueDefinition).not.toHaveBeenCalled()
  })
})

describe('the time a run is told it was due', () => {
  const planned = new Date('2026-12-07T08:00:00Z')
  const rearmed = '2026-12-09T10:00:00Z'

  it.each([
    ['the date somebody chose, for a one-off held back with its project', 'once', planned.toISOString()],
    ['the occurrence, for a schedule', 'schedule', new Date(rearmed).toISOString()],
  ] as const)('is %s', async (_what, trigger, due) => {
    const { fireTaskDefinition } = await import('./fire-definition')
    const { advanceDueDefinition } = await import('./repository')
    const { fireScheduledJob } = await import('@/lib/jobs/service')
    const taken = { ...definition('d-1', 'org-a'), trigger, dueAt: trigger === 'once' ? planned : null } as TaskDefinition
    vi.mocked(advanceDueDefinition).mockImplementationOnce(takes(taken))

    await fireTaskDefinition({ definition_id: 'd-1', organization_id: 'org-a', due_at: rearmed })

    expect(vi.mocked(fireScheduledJob).mock.calls.at(-1)?.[1]?.dueAt?.toISOString()).toBe(due)
  })
})

describe('a start that has to wait', () => {
  const now = new Date('2026-12-07T08:00:00Z')
  const nextTurn = new Date('2026-12-08T08:00:00Z')
  const inMinutes = (minutes: number) => new Date(now.getTime() + minutes * 60_000)

  it.each([
    ['a minute first', 0, null, nextTurn, inMinutes(1)],
    ['longer the third time', 2, null, nextTurn, inMinutes(10)],
    ['as long as the queue asks', 0, 180, nextTurn, inMinutes(3)],
    ['a quarter of an hour at most', 0, 7200, nextTurn, inMinutes(15)],
    ['three times and no more', 3, null, nextTurn, null],
    ['never into its next turn', 1, null, inMinutes(3), null],
    ['for a one-off as well, which has no next turn', 0, null, null, inMinutes(1)],
  ])('waits %s', async (_what, attempt, retryAfter, turn, until) => {
    const { waitUntilFor } = await import('./fire-definition')
    expect(waitUntilFor(attempt, turn, now)(retryAfter)).toEqual(until)
  })

  const fire = async (kept: boolean) => {
    const { fireTaskDefinition } = await import('./fire-definition')
    const { advanceDueDefinition, postponeDefinition } = await import('./repository')
    const { fireScheduledJob } = await import('@/lib/jobs/service')
    const taken = { ...definition('d-1', 'org-a'), trigger: 'schedule', nextRunAt: nextTurn } as TaskDefinition
    const waiting = { ...taken, nextRunAt: inMinutes(4) }
    vi.mocked(advanceDueDefinition).mockImplementationOnce(takes(taken))
    vi.mocked(fireScheduledJob).mockRejectedValueOnce(new RunPostponedError(inMinutes(4)))
    vi.mocked(postponeDefinition).mockResolvedValueOnce(kept ? waiting : null)
    const outcome = await fireTaskDefinition(
      { definition_id: 'd-1', organization_id: 'org-a', due_at: now.toISOString(), attempt: '1', first_due_at: '2026-12-07T07:59:00.000Z' },
      now,
    )
    expect(outcome).toEqual({ fired: false, reason: 'postponed' })
    expect(postponeDefinition).toHaveBeenLastCalledWith(expect.objectContaining({ id: taken.id, nextRunAt: nextTurn }), inMinutes(4))
    return { taken, waiting }
  }

  it('comes back by itself, counting its tries and knowing when it was first due', async () => {
    const { waiting } = await fire(true)
    expect(syncScheduledRun.mock.calls.at(-1)).toEqual([waiting, now, { attempt: '2', first_due_at: '2026-12-07T07:59:00.000Z' }])
  })

  it('does not come back once it was paused or changed meanwhile', async () => {
    const { taken } = await fire(false)
    expect(syncScheduledRun.mock.calls).toEqual([[expect.objectContaining({ id: taken.id, nextRunAt: nextTurn }), now]])
  })
})

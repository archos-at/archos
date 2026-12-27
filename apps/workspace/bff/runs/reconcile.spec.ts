/**
 * @vitest-environment node
 */

import { RUN_STATUSES_WITH_A_JOB } from '@/lib/tasks/task-vocabulary'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/tasks/repository', () => ({
  claimRunsToReconcile: vi.fn(),
  claimClosedRunsToHeal: vi.fn(),
  releaseHealClaim: vi.fn(),
}))
vi.mock('@/lib/tasks/service', () => ({ recordRunOutcome: vi.fn() }))
vi.mock('./service', () => ({
  readRunMessage: vi.fn(),
  settleRunLedger: vi.fn(),
  writeRunReport: vi.fn(),
}))
vi.mock('@/lib/jobs/backend-client', () => ({ fetchBackendJobOutcome: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
  withPlatformAccess: vi.fn(async (_why: string, run: () => Promise<unknown>) => run()),
}))

import type { TaskRun } from '@/lib/db/schema/task-model'
import { emptySkillSnapshot } from '@/lib/jobs/types'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { fetchBackendJobOutcome, type BackendJobOutcome } from '@/lib/jobs/backend-client'
import { claimClosedRunsToHeal, claimRunsToReconcile, releaseHealClaim } from '@/lib/tasks/repository'
import { recordRunOutcome } from '@/lib/tasks/service'
import {
  decideReconciliation,
  endingOfClosedRun,
  HEAL_BATCH,
  LOST_JOB_REASON,
  NEVER_SUBMITTED_REASON,
  OUTLIVED_REASON,
  readReconcileConfig,
  reconcileRun,
  reconcileStaleRuns,
  type JobProbe,
} from './reconcile'
import { readRunMessage, settleRunLedger, writeRunReport } from './service'

const NOW = new Date('2026-09-27T12:00:00.000Z')
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)
const CONFIG = { staleMinutes: 10, unknownGraceMinutes: 120, maxLiveMinutes: 1440, batch: 25 }

function makeRun(overrides: Partial<TaskRun> = {}): TaskRun {
  return {
    id: 'run-1',
    organizationId: 'org_1',
    projectId: 'project-1',
    definitionId: null,
    kind: 'deep-research',
    title: 'Brandschutz',
    plan: { prompt: 'p', skill: emptySkillSnapshot(), dataSources: null, goal: 'p', subject: null },
    requesterUserId: 'user_1',
    requesterEmail: 'a@example.com',
    trigger: 'delegated',
    triggeredBy: 'user_1',
    status: 'running',
    error: null,
    skillSnapshot: emptySkillSnapshot(),
    backendJobId: 'job-1',
    conversationId: 's_conv_1',
    runMessageId: 'msg-1',
    filedDocumentId: null,
    filingStatus: null,
    filingDetail: null,
    review: null,
    reviewReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: minutesAgo(30),
    startedAt: minutesAgo(30),
    finishedAt: null,
    updatedAt: minutesAgo(30),
    reconcileCheckedAt: null,
    ...overrides,
  } as TaskRun
}

function outcome(overrides: Partial<BackendJobOutcome> = {}): BackendJobOutcome {
  return { status: 'success', error: null, report: '# Bericht', message: null, ...overrides }
}

const found = (o: Partial<BackendJobOutcome> = {}): JobProbe => ({ kind: 'found', outcome: outcome(o) })

describe('decideReconciliation', () => {
  const run = makeRun()

  it('closes a finished job exactly as its outcome says', () => {
    const message = { content: '# Bericht', metadata: { job_id: 'job-1' } }
    const decision = decideReconciliation(run, found({ message }), NOW, CONFIG)
    expect(decision).toEqual({
      kind: 'close',
      outcome: { status: 'success', error: null, report: '# Bericht' },
      message,
    })
  })

  it('carries a failure or a cancel through as the job store has it', () => {
    const failed = decideReconciliation(run, found({ status: 'failure', error: 'boom', report: null }), NOW, CONFIG)
    expect(failed).toMatchObject({ outcome: { status: 'failure', error: 'boom' } })
    const cancelled = decideReconciliation(run, found({ status: 'interrupted', report: null }), NOW, CONFIG)
    expect(cancelled).toMatchObject({ outcome: { status: 'interrupted' } })
  })

  it('leaves a job that is still working alone', () => {
    expect(decideReconciliation(run, found({ status: 'running' }), NOW, CONFIG)).toEqual({ kind: 'wait', why: 'still-running' })
    expect(decideReconciliation(run, found({ status: 'submitted' }), NOW, CONFIG)).toEqual({ kind: 'wait', why: 'still-running' })
  })

  it('does not close a run within its lifetime because the backend could not be reached', () => {
    const late = makeRun({ startedAt: minutesAgo(1439) })
    expect(decideReconciliation(late, { kind: 'unreachable' }, NOW, CONFIG)).toEqual({ kind: 'wait', why: 'unreachable' })
  })

  describe('a run past the longest a run can live, whatever the job store says (#1533)', () => {
    const outlived = { kind: 'close', outcome: { status: 'failure', error: OUTLIVED_REASON }, message: null }
    const stuck = makeRun({ status: 'queued', startedAt: null, createdAt: minutesAgo(34 * 24 * 60) })
    const probes: Array<[string, JobProbe]> = [
      ['still submitted', found({ status: 'submitted' })],
      ['still running', found({ status: 'running' })],
      ['unreachable', { kind: 'unreachable' }],
      ['not found', { kind: 'not-found' }],
      ['never submitted', { kind: 'no-job' }],
    ]

    it.each(probes)('is never left waiting when the job is %s', (_, probe) => {
      expect(decideReconciliation(stuck, probe, NOW, CONFIG).kind).toBe('close')
    })

    it('says it outlived its lifetime where nothing else ended it', () => {
      expect(decideReconciliation(stuck, found({ status: 'submitted' }), NOW, CONFIG)).toEqual(outlived)
      expect(decideReconciliation(stuck, { kind: 'unreachable' }, NOW, CONFIG)).toEqual(outlived)
    })

    it('still takes a finished job’s own outcome over the ceiling', () => {
      expect(decideReconciliation(stuck, found({ status: 'success' }), NOW, CONFIG)).toMatchObject({ outcome: { status: 'success' } })
    })
  })

  it('waits out the grace before failing a job the store cannot find', () => {
    const young = makeRun({ startedAt: minutesAgo(119) })
    expect(decideReconciliation(young, { kind: 'not-found' }, NOW, CONFIG)).toEqual({ kind: 'wait', why: 'within-grace' })

    const old = makeRun({ startedAt: minutesAgo(121) })
    expect(decideReconciliation(old, { kind: 'not-found' }, NOW, CONFIG)).toMatchObject({
      kind: 'close',
      outcome: { status: 'failure', error: LOST_JOB_REASON },
      message: null,
    })
  })

  it('judges a run that never started by when it was created, and says it never reached the worker', () => {
    const queued = makeRun({ status: 'queued', backendJobId: null, startedAt: null, createdAt: minutesAgo(200) })
    expect(decideReconciliation(queued, { kind: 'no-job' }, NOW, CONFIG)).toMatchObject({
      kind: 'close',
      outcome: { status: 'failure', error: NEVER_SUBMITTED_REASON },
    })
    const fresh = makeRun({ status: 'queued', backendJobId: null, startedAt: null, createdAt: minutesAgo(5) })
    expect(decideReconciliation(fresh, { kind: 'no-job' }, NOW, CONFIG)).toEqual({ kind: 'wait', why: 'within-grace' })
  })
})

describe('readReconcileConfig', () => {
  it('reads the two knobs and never lets the grace be shorter than the window', () => {
    expect(
      readReconcileConfig({ RUN_RECONCILE_STALE_MINUTES: '15', RUN_RECONCILE_UNKNOWN_GRACE_MINUTES: '60' }),
    ).toMatchObject({ staleMinutes: 15, unknownGraceMinutes: 60 })
    expect(
      readReconcileConfig({ RUN_RECONCILE_STALE_MINUTES: '30', RUN_RECONCILE_UNKNOWN_GRACE_MINUTES: '5' }),
    ).toMatchObject({ staleMinutes: 30, unknownGraceMinutes: 30 })
    expect(readReconcileConfig({ RUN_RECONCILE_STALE_MINUTES: '0' }).staleMinutes).toBe(10)
  })

  it('bounds a live run at a day, and never below the grace', () => {
    expect(readReconcileConfig({}).maxLiveMinutes).toBe(1440)
    expect(readReconcileConfig({ RUN_RECONCILE_MAX_LIVE_MINUTES: '30', RUN_RECONCILE_UNKNOWN_GRACE_MINUTES: '60' }).maxLiveMinutes).toBe(60)
  })
})

describe('reconcileRun', () => {
  const message = { content: '# Bericht', metadata: { job_id: 'job-1' } }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(recordRunOutcome).mockResolvedValue({ notified: true, filed: null, closed: true })
    vi.mocked(fetchBackendJobOutcome).mockResolvedValue(outcome({ message }))
  })

  it('asks the job store with the run’s own backend id and organization', async () => {
    vi.mocked(readRunMessage).mockResolvedValue(null)
    await reconcileRun(makeRun(), CONFIG, NOW)
    expect(fetchBackendJobOutcome).toHaveBeenCalledWith('job-1', 'org_1')
  })

  it('fills an empty message, then closes the row (and its block) through the one outcome recorder', async () => {
    vi.mocked(readRunMessage).mockResolvedValue({ content: '', ledger: null })
    const order: string[] = []
    vi.mocked(writeRunReport).mockImplementation(async () => {
      order.push('message')
      return { runId: 'run-1', conversationId: 's_conv_1', messageId: 'msg-1' }
    })
    vi.mocked(recordRunOutcome).mockImplementation(async () => {
      order.push('row')
      return { notified: true, filed: null, closed: true }
    })

    const run = makeRun()
    expect(await reconcileRun(run, CONFIG, NOW)).toBe('closed')

    expect(writeRunReport).toHaveBeenCalledWith('job-1', message)
    expect(settleRunLedger).not.toHaveBeenCalled()
    expect(recordRunOutcome).toHaveBeenCalledWith(
      run,
      { status: 'success', error: null, report: '# Bericht' },
      { onlyIfActive: true, from: RUN_STATUSES_WITH_A_JOB },
    )
    expect(order).toEqual(['message', 'row'])
  })

  it('leaves a message the worker’s write did fill alone', async () => {
    vi.mocked(readRunMessage).mockResolvedValue({ content: '# Bericht', ledger: null })

    await reconcileRun(makeRun(), CONFIG, NOW)

    expect(writeRunReport).not.toHaveBeenCalled()
    expect(recordRunOutcome).toHaveBeenCalledTimes(1)
  })

  it('is idempotent: a run another path closed first is reported as already closed and nothing more', async () => {
    vi.mocked(readRunMessage).mockResolvedValue({ content: '# Bericht', ledger: null })
    vi.mocked(recordRunOutcome).mockResolvedValue({ notified: false, filed: null, closed: false })

    expect(await reconcileRun(makeRun(), CONFIG, NOW)).toBe('already-closed')
  })

  it('writes nothing at all for a job still running', async () => {
    vi.mocked(fetchBackendJobOutcome).mockResolvedValue(outcome({ status: 'running', report: null }))

    expect(await reconcileRun(makeRun(), CONFIG, NOW)).toBe('waiting')
    expect(readRunMessage).not.toHaveBeenCalled()
    expect(recordRunOutcome).not.toHaveBeenCalled()
  })

  it('treats an unreachable backend as a reason to wait within the run’s lifetime, not to fail the run', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(fetchBackendJobOutcome).mockRejectedValue(new Error('ECONNREFUSED'))

    expect(await reconcileRun(makeRun({ startedAt: minutesAgo(1_000) }), CONFIG, NOW)).toBe('waiting')
    expect(recordRunOutcome).not.toHaveBeenCalled()
  })

  it('closes a run with no message of its own through the row alone', async () => {
    vi.mocked(readRunMessage).mockResolvedValue(null)
    expect(await reconcileRun(makeRun({ conversationId: null, runMessageId: null }), CONFIG, NOW)).toBe('closed')
    expect(writeRunReport).not.toHaveBeenCalled()
  })

  it('does not close the row when the report write breaks', async () => {
    vi.mocked(readRunMessage).mockResolvedValue({ content: '', ledger: null })
    vi.mocked(writeRunReport).mockRejectedValueOnce(new Error('db down'))
    await expect(reconcileRun(makeRun(), CONFIG, NOW)).rejects.toThrow('db down')
    expect(recordRunOutcome).not.toHaveBeenCalled()
  })

  describe('a job the store cannot produce, whose block already reads done', () => {
    const doneLedger = {
      runId: 'run-1',
      status: 'done' as const,
      phases: [],
      steps: [],
      result: { filedAt: minutesAgo(200).toISOString() },
      startedAt: minutesAgo(240).toISOString(),
      updatedAt: minutesAgo(200).toISOString(),
    }

    it('closes a lost job as a success, with the report its message holds', async () => {
      vi.mocked(fetchBackendJobOutcome).mockResolvedValue(null)
      vi.mocked(readRunMessage).mockResolvedValue({ content: '# Bericht\n', ledger: doneLedger })
      const run = makeRun({ startedAt: minutesAgo(240) })

      expect(await reconcileRun(run, CONFIG, NOW)).toBe('closed')

      expect(recordRunOutcome).toHaveBeenCalledWith(run, { status: 'success', report: '# Bericht' }, { onlyIfActive: true, from: RUN_STATUSES_WITH_A_JOB })
      expect(writeRunReport).not.toHaveBeenCalled()
    })

    it('does not wait out the grace, and does the same for a run with no job id', async () => {
      vi.mocked(readRunMessage).mockResolvedValue({ content: '', ledger: doneLedger })
      const run = makeRun({ backendJobId: null, startedAt: minutesAgo(15) })

      expect(await reconcileRun(run, CONFIG, NOW)).toBe('closed')

      expect(recordRunOutcome).toHaveBeenCalledWith(run, { status: 'success', report: null }, { onlyIfActive: true, from: RUN_STATUSES_WITH_A_JOB })
    })

    it('still fails a lost job whose block reads as live, after the grace', async () => {
      vi.mocked(fetchBackendJobOutcome).mockResolvedValue(null)
      vi.mocked(readRunMessage).mockResolvedValue({ content: '', ledger: { ...doneLedger, status: 'running', result: undefined } })
      const run = makeRun({ startedAt: minutesAgo(240) })

      await reconcileRun(run, CONFIG, NOW)

      expect(recordRunOutcome).toHaveBeenCalledWith(
        run,
        { status: 'failure', error: LOST_JOB_REASON },
        { onlyIfActive: true, from: RUN_STATUSES_WITH_A_JOB },
      )
    })

    it('believes the job store over the block when the store has the job', async () => {
      vi.mocked(fetchBackendJobOutcome).mockResolvedValue(outcome({ report: '# Aus dem Speicher' }))
      vi.mocked(readRunMessage).mockResolvedValue({ content: '# Bericht', ledger: doneLedger })

      await reconcileRun(makeRun(), CONFIG, NOW)

      expect(recordRunOutcome).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ status: 'success', report: '# Aus dem Speicher' }),
        { onlyIfActive: true, from: RUN_STATUSES_WITH_A_JOB },
      )
    })
  })
})

describe('endingOfClosedRun', () => {
  it('reads the ending off the row, which the job store’s verdict closed', () => {
    expect(endingOfClosedRun({ status: 'succeeded', error: null })).toEqual({ status: 'success' })
    expect(endingOfClosedRun({ status: 'interrupted', error: 'cancelled by user' })).toEqual({ status: 'interrupted' })
    expect(endingOfClosedRun({ status: 'failed', error: 'Job timed out' })).toEqual({
      status: 'failure',
      error: 'Job timed out',
    })
    expect(endingOfClosedRun({ status: 'error', error: null })).toEqual({ status: 'failure', error: null })
  })
})

describe('reconcileStaleRuns', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(readRunMessage).mockResolvedValue(null)
    vi.mocked(recordRunOutcome).mockResolvedValue({ notified: true, filed: null, closed: true })
    vi.mocked(claimClosedRunsToHeal).mockResolvedValue([])
  })

  it('claims under platform access with the stale cutoff, then works each run inside its own organization', async () => {
    const runs = [makeRun({ id: 'a', organizationId: 'org_a' }), makeRun({ id: 'b', organizationId: 'org_b', backendJobId: 'job-b' })]
    vi.mocked(claimRunsToReconcile).mockResolvedValue(runs)
    vi.mocked(fetchBackendJobOutcome).mockImplementation(async (jobId) =>
      jobId === 'job-b' ? outcome({ status: 'running', report: null }) : outcome(),
    )

    const result = await reconcileStaleRuns(NOW, CONFIG)

    expect(withPlatformAccess).toHaveBeenCalledTimes(2)
    expect(claimRunsToReconcile).toHaveBeenCalledWith(minutesAgo(10), 25)
    expect(vi.mocked(withTenant).mock.calls.map(([scope]) => scope)).toEqual([
      { organizationId: 'org_a' },
      { organizationId: 'org_b' },
    ])
    expect(result).toEqual({ checked: 2, closed: 1, alreadyClosed: 0, waiting: 1, healed: 0, failed: 0 })
  })

  it('one run’s failure costs no other run its turn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(claimRunsToReconcile).mockResolvedValue([makeRun({ id: 'a' }), makeRun({ id: 'b' })])
    vi.mocked(fetchBackendJobOutcome).mockResolvedValue(outcome())
    vi.mocked(recordRunOutcome)
      .mockRejectedValueOnce(new Error('inbox down'))
      .mockResolvedValueOnce({ notified: true, filed: null, closed: true })

    expect(await reconcileStaleRuns(NOW, CONFIG)).toMatchObject({ checked: 2, closed: 1, failed: 1 })
  })

  it('does nothing when nothing is due', async () => {
    vi.mocked(claimRunsToReconcile).mockResolvedValue([])
    expect(await reconcileStaleRuns(NOW, CONFIG)).toEqual({
      checked: 0,
      closed: 0,
      alreadyClosed: 0,
      waiting: 0,
      healed: 0,
      failed: 0,
    })
    expect(fetchBackendJobOutcome).not.toHaveBeenCalled()
    expect(settleRunLedger).not.toHaveBeenCalled()
  })

  it('heals the block of every closed run nothing looked at since it ended, inside its own organization', async () => {
    vi.mocked(claimRunsToReconcile).mockResolvedValue([])
    const reaped = makeRun({
      id: 'a',
      organizationId: 'org_a',
      status: 'failed',
      error: 'Job timed out',
      finishedAt: minutesAgo(3 * 24 * 60),
    })
    const cancelled = makeRun({ id: 'b', organizationId: 'org_b', status: 'interrupted' })
    const settled = makeRun({ id: 'c', organizationId: 'org_c', status: 'succeeded' })
    vi.mocked(claimClosedRunsToHeal).mockResolvedValue([reaped, cancelled, settled])
    vi.mocked(settleRunLedger).mockImplementation(async (run) => run.id !== 'c')

    const result = await reconcileStaleRuns(NOW, CONFIG)

    expect(claimClosedRunsToHeal).toHaveBeenCalledWith(HEAL_BATCH)
    expect(settleRunLedger).toHaveBeenCalledWith(
      reaped,
      { status: 'failure', error: 'Job timed out' },
      minutesAgo(3 * 24 * 60),
    )
    expect(settleRunLedger).toHaveBeenCalledWith(cancelled, { status: 'interrupted' }, NOW)
    expect(vi.mocked(withTenant).mock.calls.map(([scope]) => scope)).toEqual([
      { organizationId: 'org_a' },
      { organizationId: 'org_b' },
      { organizationId: 'org_c' },
    ])
    expect(result).toMatchObject({ healed: 2, failed: 0 })
  })

  it('a heal that breaks costs no other run its heal, and is counted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(claimRunsToReconcile).mockResolvedValue([])
    vi.mocked(claimClosedRunsToHeal).mockResolvedValue([
      makeRun({ id: 'a', status: 'failed' }),
      makeRun({ id: 'b', status: 'failed' }),
    ])
    vi.mocked(settleRunLedger).mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(true)

    expect(await reconcileStaleRuns(NOW, CONFIG)).toMatchObject({ healed: 1, failed: 1 })
  })

  it('hands a run whose heal broke back to the next sweep, and only that run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(claimRunsToReconcile).mockResolvedValue([])
    vi.mocked(claimClosedRunsToHeal).mockResolvedValue([
      makeRun({ id: 'a', organizationId: 'org_a', status: 'failed' }),
      makeRun({ id: 'b', status: 'failed' }),
    ])
    vi.mocked(settleRunLedger).mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(true)

    await reconcileStaleRuns(NOW, CONFIG)

    expect(releaseHealClaim).toHaveBeenCalledTimes(1)
    expect(releaseHealClaim).toHaveBeenCalledWith('a')
    expect(withTenant).toHaveBeenCalledWith({ organizationId: 'org_a' }, expect.any(Function))
  })

  it('a release that breaks too is logged, and costs the sweep nothing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(claimRunsToReconcile).mockResolvedValue([])
    vi.mocked(claimClosedRunsToHeal).mockResolvedValue([
      makeRun({ id: 'a', status: 'failed' }),
      makeRun({ id: 'b', status: 'failed' }),
    ])
    vi.mocked(settleRunLedger).mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(true)
    vi.mocked(releaseHealClaim).mockRejectedValueOnce(new Error('still down'))

    expect(await reconcileStaleRuns(NOW, CONFIG)).toMatchObject({ healed: 1, failed: 1 })
    expect(logged).toHaveBeenCalledWith(
      '[runs] reconcile: closed run',
      'a',
      'could not be handed back to the heal',
      expect.any(Error),
    )
  })
})

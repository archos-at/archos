/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/jobs-queue/enqueue.integration.spec.ts
 */
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BFF_JOB_PRIORITY } from './types'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_enqueue_${Date.now()}`

const triggerBffJob = vi.hoisted(() => vi.fn())
vi.mock('./orchestrator', () => ({ triggerBffJob }))

describe.skipIf(!url)('the run of a job stored in a transaction', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let context: typeof import('@/lib/db/tenant-context')
  let enqueueJob: typeof import('./enqueue').enqueueJob
  let rowSeen: Promise<boolean>[] = []

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    context = await import('@/lib/db/tenant-context')
    db = (await import('@/lib/db')).getDb()
    enqueueJob = (await import('./enqueue')).enqueueJob
  }, 60_000)

  beforeEach(() => {
    rowSeen = []
    triggerBffJob.mockReset().mockImplementation(({ job_id }: { job_id: string }) => {
      rowSeen.push(stored(job_id))
      return Promise.resolve()
    })
  })

  afterAll(async () => {
    if (!db) return
    await context.withPlatformAccess('test teardown', () => db.execute(sql`DELETE FROM bff_job_queue WHERE lane = ${ORG}`))
    await (await import('@/lib/db')).closeDb()
  })

  const stored = (jobId: string) =>
    context.withPlatformAccess('test: what a worker would find', async () =>
      Array.from(await db.execute(sql`SELECT 1 FROM bff_job_queue WHERE job_id = ${jobId}::uuid`)).length > 0
    )
  const job = { kind: 'inbox_push' as const, organizationId: ORG, payload: { id: 'x' }, priority: BFF_JOB_PRIORITY.bulk }
  const inTransaction = <T,>(body: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>) =>
    context.withTenant({ organizationId: ORG }, () => db.transaction(body))

  it('starts once the row can be seen by a worker, not before', async () => {
    const before = await inTransaction(async (tx) => {
      await enqueueJob(job, tx)
      await tx.execute(sql`SELECT pg_sleep(0.05)`)
      return triggerBffJob.mock.calls.length
    })

    expect(before).toBe(0)
    await vi.waitFor(() => expect(triggerBffJob).toHaveBeenCalledTimes(1))
    expect(await Promise.all(rowSeen)).toEqual([true])
  })

  it('holds neither the transaction nor its caller while the engine does not answer', async () => {
    triggerBffJob.mockImplementation(() => new Promise(() => {}))
    const { jobId } = await inTransaction((tx) => enqueueJob(job, tx))
    expect(await stored(jobId)).toBe(true)
  })

  it('never starts for a transaction that rolled back', async () => {
    await expect(
      inTransaction(async (tx) => {
        await enqueueJob(job, tx)
        throw new Error('undo')
      })
    ).rejects.toThrow('undo')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(triggerBffJob).not.toHaveBeenCalled()
  })

  it('drops only the starts of a savepoint that rolled back, and starts the others once, after the outer commit', async () => {
    const kept: string[] = []
    const early = await inTransaction(async (tx) => {
      kept.push((await enqueueJob(job, tx)).jobId)
      await tx
        .transaction(async (inner) => {
          await enqueueJob(job, inner)
          await inner.transaction(async (innermost) => void (await enqueueJob(job, innermost)))
          throw new Error('undo the inner one')
        })
        .catch(() => undefined)
      await tx.transaction(async (inner) => void kept.push((await enqueueJob(job, inner)).jobId))
      return triggerBffJob.mock.calls.length
    })

    expect(early).toBe(0)
    await vi.waitFor(() => expect(triggerBffJob).toHaveBeenCalledTimes(2))
    expect(triggerBffJob.mock.calls.map(([run]) => run.job_id)).toEqual(kept)
    expect(await Promise.all(rowSeen)).toEqual([true, true])
  })

  it('logs a start that fails after the commit with its job, and rejects nowhere', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    triggerBffJob.mockRejectedValue(new Error('engine away'))
    const { jobId } = await inTransaction((tx) => enqueueJob(job, tx))

    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining(jobId), expect.any(Error)))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(unhandled).not.toHaveBeenCalled()
    expect(await stored(jobId)).toBe(true)
    process.off('unhandledRejection', unhandled)
    warn.mockRestore()
  })

  it('starts at once for a job stored on its own, whatever becomes of a transaction around it', async () => {
    await expect(
      inTransaction(async () => {
        await enqueueJob(job)
        throw new Error('undo')
      })
    ).rejects.toThrow('undo')
    await vi.waitFor(() => expect(triggerBffJob).toHaveBeenCalledTimes(1))
    expect(await Promise.all(rowSeen)).toEqual([true])
  })
})

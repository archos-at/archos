import { beforeEach, describe, expect, it, vi } from 'vitest'

const triggerBffJob = vi.hoisted(() => vi.fn(async (_run: { priority: string }) => {}))
vi.mock('@/lib/jobs-queue/orchestrator', () => ({ triggerBffJob }))
vi.mock('@/lib/jobs-queue/repository', () => ({ insertJobIfAbsent: vi.fn(async () => true) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))

import { insertJobIfAbsent } from '@/lib/jobs-queue/repository'
import { planRevisionChanges, queueRevisionChanges, type PickedPage } from './changes-queue'

const request = { organizationId: 'org-1', actorUserId: 'anna', documentId: 'plan', versionId: 'v2', olderDocumentId: 'plan', olderVersionId: 'v1' }
const picked = { page: 1, points: { older: [], newer: [] } } as unknown as PickedPage

beforeEach(() => vi.clearAllMocks())

describe('the comparison of two revisions', () => {
  it.each([
    ['an upload', null, 'bulk'],
    ['points a person picked and waits for', picked, 'interactive'],
  ] as const)('starts its run with %s, instead of waiting for the sweep', async (_what, points, priority) => {
    const job = planRevisionChanges(request, points)!
    expect(await queueRevisionChanges(job)).toBe(true)
    await vi.waitFor(() =>
      expect(triggerBffJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'revision_changes', job_id: job.jobId, priority }), {})
    )
  })

  it('starts nothing for a pair that is compared already', async () => {
    vi.mocked(insertJobIfAbsent).mockResolvedValueOnce(false)
    expect(await queueRevisionChanges(planRevisionChanges(request)!)).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(triggerBffJob).not.toHaveBeenCalled()
  })
})

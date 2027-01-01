import { vi } from 'vitest'
import type * as Repository from '@/lib/scheduling/repository'
import type { TaskDefinition } from '@/lib/db/schema/task-model'
import type * as JobsService from '@/lib/jobs/service'

export function firingJobsService() {
  return {
    fireScheduledJob: vi.fn<typeof JobsService.fireScheduledJob>(async () => ({ fired: true })),
    requireFireableNow: vi.fn<typeof JobsService.requireFireableNow>(async () => undefined),
    recordStartedRun: vi.fn<typeof JobsService.recordStartedRun>(),
  }
}

export const takes =
  (row: TaskDefinition): typeof Repository.advanceDueDefinition =>
  async (_id, _organizationId, _dueAt, _advance, starting) => ({ definition: { ...row, startingRun: starting(row) }, fire: true })

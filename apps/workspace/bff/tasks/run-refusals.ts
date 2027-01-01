import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import type { TaskRunStatus } from './task-vocabulary'

export const RUN_REFUSED_BECAUSE = {
  automationOff: 'Automation disabled for organization',
  requesterLeft: 'The requester is no longer a member of the organization',
  requesterLeftProject: 'The requester can no longer open the project',
  previousRunning: 'The previous run was still in progress',
} as const

const EXPECTED_SKIPS: ReadonlySet<string> = new Set([
  ...Object.values(SCHEDULE_SKIPPED_BECAUSE),
  RUN_REFUSED_BECAUSE.automationOff,
  RUN_REFUSED_BECAUSE.previousRunning,
])

/** A run that should have started and could not, as opposed to one somebody's decision or the run before it held back. */
export function failedToStart(run: { status: TaskRunStatus; error: string | null }): boolean {
  return run.status === 'error' || (run.status === 'skipped' && !EXPECTED_SKIPS.has(run.error ?? ''))
}

import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import { isBrokenRunStatus } from '@/lib/tasks/run-display'
import { RUN_REFUSED_BECAUSE } from '@/lib/tasks/run-refusals'
import type { TaskRunStatus } from '@/lib/tasks/task-vocabulary'

const REFUSED = {
  [SCHEDULE_SKIPPED_BECAUSE.paused]: 'projectPaused',
  [SCHEDULE_SKIPPED_BECAUSE.closed]: 'projectClosed',
  [RUN_REFUSED_BECAUSE.automationOff]: 'automationOff',
  [RUN_REFUSED_BECAUSE.requesterLeft]: 'requesterLeft',
  [RUN_REFUSED_BECAUSE.requesterLeftProject]: 'requesterLeftProject',
  [RUN_REFUSED_BECAUSE.previousRunning]: 'previousRunning',
} as const

type Refusal = (typeof REFUSED)[keyof typeof REFUSED]

export interface RunProblem {
  copyKey: `result.refused.${Refusal}` | 'result.notStarted' | 'result.skipped' | 'result.failed'
}

export function runProblem(run: { status: TaskRunStatus; error: string | null }): RunProblem {
  const refusal = Object.entries(REFUSED).find(([reason]) => reason === run.error)?.[1]
  if (refusal) return { copyKey: `result.refused.${refusal}` }
  return { copyKey: run.status === 'error' ? 'result.notStarted' : run.status === 'skipped' ? 'result.skipped' : 'result.failed' }
}

export function chatlessRunProblem(run: {
  status: TaskRunStatus
  error: string | null
  conversationId: string | null
}): RunProblem | null {
  if (run.conversationId) return null
  return isBrokenRunStatus(run.status) || run.status === 'skipped' ? runProblem(run) : null
}

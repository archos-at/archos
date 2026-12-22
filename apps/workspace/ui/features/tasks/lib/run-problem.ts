import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import { RUN_REFUSED_BECAUSE } from '@/lib/tasks/run-refusals'
import type { TaskRunStatus } from '@/lib/tasks/task-vocabulary'

const REFUSED = {
  [SCHEDULE_SKIPPED_BECAUSE.paused]: 'projectPaused',
  [SCHEDULE_SKIPPED_BECAUSE.closed]: 'projectClosed',
  [RUN_REFUSED_BECAUSE.automationOff]: 'automationOff',
  [RUN_REFUSED_BECAUSE.requesterLeft]: 'requesterLeft',
} as const

type Refusal = (typeof REFUSED)[keyof typeof REFUSED]

export interface RunProblem {
  copyKey: `result.refused.${Refusal}` | 'result.notStarted' | 'result.skipped' | 'result.failed'
  technical: string | null
}

export function runProblem(run: { status: TaskRunStatus; error: string | null }): RunProblem {
  const refusal = Object.entries(REFUSED).find(([reason]) => reason === run.error)?.[1]
  if (refusal) return { copyKey: `result.refused.${refusal}`, technical: null }
  const copyKey = run.status === 'error' ? 'result.notStarted' : run.status === 'skipped' ? 'result.skipped' : 'result.failed'
  return { copyKey, technical: run.error }
}

import type { TaskRunView } from '@/lib/tasks/task-wire'
import type { TaskRunStatus } from '@/lib/tasks/task-vocabulary'

export type RunOutcome = TaskRunStatus | 'approval' | 'filed' | 'rejected'

const OF_APPROVAL = { open: 'approval', filed: 'filed', rejected: 'rejected' } as const

/** What a run is waiting for or came to, in the one word every list shows. */
export function runOutcome(run: Pick<TaskRunView, 'status' | 'approval'>): RunOutcome {
  return run.status === 'succeeded' && run.approval ? OF_APPROVAL[run.approval.state] : run.status
}

export const waitsForPerson = (run: Pick<TaskRunView, 'status' | 'approval'>): boolean =>
  ['waiting', 'approval'].includes(runOutcome(run))

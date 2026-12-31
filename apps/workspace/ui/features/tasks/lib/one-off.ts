import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'

type OneOff = Pick<TaskView, 'enabled' | 'scheduleCron' | 'dueAt' | 'nextRunAt' | 'lastRunAt'>
type LastRun = Pick<TaskRunView, 'status' | 'error'> | null

const PARKED: ReadonlySet<string | null> = new Set(Object.values(SCHEDULE_SKIPPED_BECAUSE))

/** Its one time has come and gone. Not so while its project is parked: then it still runs once the project is active again. */
export function hadItsTurn(task: OneOff, lastRun: LastRun): boolean {
  if (!task.enabled || task.scheduleCron || !task.dueAt || task.nextRunAt || !task.lastRunAt) return false
  return !(lastRun?.status === 'skipped' && PARKED.has(lastRun.error))
}

export function isDone(task: OneOff, lastRun: LastRun): boolean {
  return hadItsTurn(task, lastRun) && (!lastRun || lastRun.status === 'succeeded')
}

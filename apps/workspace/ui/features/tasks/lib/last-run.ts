import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'

export const lastRunOf = (task: TaskView): TaskRunView | null => task.lastRun ?? null

export const lastGroundedRunOf = (task: TaskView): TaskRunView | null =>
  task.lastRun?.grounding ? task.lastRun : (task.lastGroundedRun ?? null)

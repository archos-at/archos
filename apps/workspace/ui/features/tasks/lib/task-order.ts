import type { TaskView } from '@/lib/tasks/task-wire'

export interface OrderedTasks {
  pinned: TaskView[]
  rest: TaskView[]
}

const lastTouched = (task: TaskView): string => task.lastRunAt ?? task.updatedAt ?? task.createdAt

export function orderTasks(tasks: readonly TaskView[]): OrderedTasks {
  const pinned = tasks
    .filter((task) => task.pinnedAt !== null)
    .sort((a, b) => (a.pinnedAt ?? '').localeCompare(b.pinnedAt ?? ''))
  const rest = tasks
    .filter((task) => task.pinnedAt === null)
    .sort((a, b) => lastTouched(b).localeCompare(lastTouched(a)))
  return { pinned, rest }
}

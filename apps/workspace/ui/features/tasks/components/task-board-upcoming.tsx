'use client'

import type { JSX } from 'react'
import { CalendarClock } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { OFFICE_TIME_ZONE } from '@/lib/format'
import type { TaskView } from '@/lib/tasks/task-wire'

const UPCOMING_SHOWN = 4

export function upcomingTasks(tasks: readonly TaskView[]): TaskView[] {
  return tasks
    .filter((task) => task.enabled && task.nextRunAt !== null)
    .sort((a, b) => (a.nextRunAt ?? '').localeCompare(b.nextRunAt ?? ''))
    .slice(0, UPCOMING_SHOWN)
}

export function TaskBoardUpcoming({
  tasks,
  onSelect,
}: {
  tasks: readonly TaskView[]
  onSelect: (task: TaskView) => void
}): JSX.Element | null {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const upcoming = upcomingTasks(tasks)
  if (upcoming.length === 0) return null
  return (
    <section className="pb-6" aria-label={t('board.upcoming')} data-testid="task-board-upcoming">
      <p className="text-meta text-muted-foreground flex h-8 items-center gap-1.5 pl-3">
        <CalendarClock className="size-3" aria-hidden />
        {t('board.upcoming')}
      </p>
      <ul className="flex flex-col">
        {upcoming.map((task) => {
          const at = new Date(task.nextRunAt ?? '')
          const timeZone = task.scheduleTimezone || OFFICE_TIME_ZONE
          const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit', timeZone })
          const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone })
          return (
            <li key={task.id}>
              <button
                type="button"
                onClick={() => onSelect(task)}
                className="hover:bg-hover flex h-9 w-full pointer-coarse:min-h-11 items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors duration-snap ease-out"
                data-testid="task-board-upcoming-row"
              >
                <span className="text-muted-foreground w-24 shrink-0 tabular-nums">{day.format(at)}</span>
                <span className="text-muted-foreground w-11 shrink-0 tabular-nums">{time.format(at)}</span>
                <span className="min-w-0 truncate">{task.name}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

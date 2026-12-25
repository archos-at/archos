'use client'

import type { JSX } from 'react'
import { CalendarClock } from 'lucide-react'
import { AnimatePresence } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { SectionLabel } from '@/components/ui/section-label'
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
}): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { locale } = useLocale()
  const upcoming = upcomingTasks(tasks)
  return (
    <AnimatePresence initial={false}>
      {upcoming.length > 0 && (
        <HeightArrival key="upcoming">
          <section className="flex flex-col gap-2" aria-label={t('board.upcoming')} data-testid="task-board-upcoming">
            <SectionLabel as="h2" icon={CalendarClock}>
              {t('board.upcoming')}
            </SectionLabel>
            <ul className="-mx-3 grid gap-x-6 md:grid-cols-2">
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
        </HeightArrival>
      )}
    </AnimatePresence>
  )
}

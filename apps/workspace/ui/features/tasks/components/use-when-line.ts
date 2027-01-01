import { useNextRun, whenSummary } from '@/features/jobs'
import { useLocale, useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { OFFICE_TIME_ZONE, formatMomentNamingToday } from '@/lib/format'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { isDone } from '../lib/one-off'

/** „Jeden Montag um 07:00 Uhr · nächster Lauf …“, or for one without a schedule when it last ran. */
const unbroken = (at: string, locale: string): string => formatMomentNamingToday(at, locale).replaceAll(' ', '\u00A0')

export function useWhenLine(task: TaskView, lastRun: TaskRunView | null): string {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const { locale } = useLocale()
  const scheduled = task.scheduleCron !== null || task.dueAt !== null
  const computed = useNextRun(task.enabled && !task.nextRunAt ? task.scheduleCron : null, task.scheduleTimezone)
  const next = task.nextRunAt ?? computed?.toISOString() ?? null
  if (!scheduled) {
    const ran = lastRun?.createdAt ?? task.lastRunAt
    if (!task.enabled) return `${t('brief.onDemandShort')} · ${t('board.paused')}`
    return `${t('brief.onDemandShort')} · ${ran ? t('board.lastRun', { when: unbroken(ran, locale) }) : t('board.neverRun')}`
  }
  const summary = whenSummary(tj, task, locale, { withTimezone: task.scheduleTimezone !== OFFICE_TIME_ZONE })
  if (!task.enabled) return `${summary} · ${t('board.paused')}`
  if (isDone(task, lastRun)) return `${summary} · ${tj('list.onceDone')}`
  if (task.ownerGone) return `${summary} · ${t('board.ownerGone')}`
  return next && task.scheduleCron ? `${summary} · ${t('brief.nextRun', { when: unbroken(next, locale) })}` : summary
}

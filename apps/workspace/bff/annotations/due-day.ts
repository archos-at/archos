import { addCalendarDays } from '@/lib/format'

export type DueReminder = 'due_soon' | 'overdue'

export function reminderOn(dueOn: string, today: string): DueReminder | null {
  if (dueOn < today) return 'overdue'
  return dueOn <= addCalendarDays(today, 1) ? 'due_soon' : null
}

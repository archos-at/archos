import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { addCalendarDays, calendarDayIn } from '@/lib/format'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { countAskingPeople, countQuestionsPerDay, type DailyQuestions } from './activity-repository'

const TREND_DAYS = 30

export interface ProjectActivity {
  questionsThisMonth: number
  peopleThisMonth: number
  daily: DailyQuestions[]
}

export async function getProjectActivity(
  session: AuthorizedSession,
  projectId: string
): Promise<ProjectActivity> {
  await requireProjectAccess(session, projectId, 'project:view')

  const timeZone = await officeTimeZone(session.organizationId)
  const today = calendarDayIn(timeZone)
  const trendStart = addCalendarDays(today, -(TREND_DAYS - 1))
  const monthStart = `${today.slice(0, 7)}-01`
  const from = monthStart < trendStart ? monthStart : trendStart

  const [rows, peopleThisMonth] = await Promise.all([
    countQuestionsPerDay(session.organizationId, projectId, { day: from, timeZone }),
    countAskingPeople(session.organizationId, projectId, { day: monthStart, timeZone }),
  ])

  const byDay = new Map(rows.map((row) => [row.day, row.questions]))
  const questionsThisMonth = rows
    .filter((row) => row.day >= monthStart)
    .reduce((sum, row) => sum + row.questions, 0)

  const daily: DailyQuestions[] = Array.from({ length: TREND_DAYS }, (_, offset) => {
    const day = addCalendarDays(trendStart, offset)
    return { day, questions: byDay.get(day) ?? 0 }
  })

  return { questionsThisMonth, peopleThisMonth, daily }
}

import { describe, expect, it } from 'vitest'
import { createAnnotationRequestSchema } from '@/lib/annotations/types'
import { startReviewRequestSchema } from '@/lib/drawing-reviews/wire'
import { createProjectIssueSchema, updateProjectIssueSchema } from '@/lib/project-issues/wire'
import { delegateTaskRequestSchema } from '@/lib/tasks/wire'
import { calendarDaySchema } from './calendar-day'

const refused = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }, field: string) =>
  result.error?.issues.filter((issue) => issue.path[0] === field).map((issue) => issue.message)

describe('a day a caller sends', () => {
  it.each(['2027-02-31', '2027-02-29', '2026-13-32', '2026-1-2', '24.12.2026'])('refuses %s', (day) => {
    expect(calendarDaySchema.safeParse(day).success).toBe(false)
  })

  it('takes a day that exists', () => {
    expect(calendarDaySchema.parse('2028-02-29')).toBe('2028-02-29')
  })

  it('is refused by name wherever a due date is set, before anything is written', () => {
    const dueOn = '2027-02-31'
    const said = ['Not a day that exists. Send it as YYYY-MM-DD.']
    expect(refused(createProjectIssueSchema.safeParse({ conversationId: 'c', messageId: crypto.randomUUID(), dueOn }), 'dueOn')).toEqual(said)
    expect(refused(updateProjectIssueSchema.safeParse({ dueOn }), 'dueOn')).toEqual(said)
    expect(refused(createAnnotationRequestSchema.safeParse({ dueOn }), 'dueOn')).toEqual(said)
    expect(refused(startReviewRequestSchema.safeParse({ dueOn }), 'dueOn')).toEqual(said)
  })

  it.each(['bis Freitag', '2027-02-31', '2027-02-31T09:00:00Z'])('a task due „%s“ is refused, not created without its date', (due) => {
    expect(refused(delegateTaskRequestSchema.safeParse({ kind: 'document', goal: 'x', due }), 'due')).toHaveLength(1)
  })
})

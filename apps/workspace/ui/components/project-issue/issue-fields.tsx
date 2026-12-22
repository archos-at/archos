'use client'

import { useEffect, useId, useState, type JSX } from 'react'
import { DateInput } from '@/components/ui/date-input'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { listIssueAssignees } from '@/lib/project-issues/client'
import type { IssueAssignee } from '@/lib/project-issues/wire'

const NOBODY = 'nobody'

export interface IssuePeople {
  people: readonly IssueAssignee[]
  failure: unknown
}

export function useIssuePeople(projectId: string, wanted: boolean): IssuePeople {
  const [state, setState] = useState<IssuePeople>({ people: [], failure: null })
  useEffect(() => {
    if (!wanted) return
    let current = true
    listIssueAssignees(projectId).then(
      (people) => current && setState({ people, failure: null }),
      (failure: unknown) => current && setState({ people: [], failure })
    )
    return () => {
      current = false
    }
  }, [projectId, wanted])
  return state
}

/** Who settles an issue and by when. */
export function IssueFields({
  people: { people, failure },
  assignee,
  dueOn,
  onAssignee,
  onDueOn,
  disabled = false,
}: {
  people: IssuePeople
  assignee: { userId: string; name: string | null } | null
  dueOn: string | null
  onAssignee: (person: { userId: string; name: string } | null) => void
  onDueOn: (day: string | null) => void
  disabled?: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const id = useId()
  const unlisted = assignee && !people.some((person) => person.userId === assignee.userId)
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field>
        <FieldLabel htmlFor={`${id}-assignee`}>{t('openPoints.issue.fields.assignee')}</FieldLabel>
        <Select
          value={assignee?.userId ?? NOBODY}
          disabled={disabled}
          onValueChange={(value) => {
            const person = people.find((candidate) => candidate.userId === value)
            onAssignee(person ? { userId: person.userId, name: person.name } : null)
          }}
        >
          <SelectTrigger id={`${id}-assignee`} className="w-full" data-testid="issue-assignee" data-attr="issue-assignee">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NOBODY}>{t('openPoints.issue.fields.nobody')}</SelectItem>
            {unlisted && <SelectItem value={assignee.userId}>{assignee.name ?? t('openPoints.issue.someone')}</SelectItem>}
            {people.map((person) => (
              <SelectItem key={person.userId} value={person.userId}>
                {person.you ? t('openPoints.issue.fields.you', { name: person.name }) : person.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {failure !== null && <FieldError>{t('openPoints.issue.fields.peopleFailed')}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-due`}>{t('openPoints.issue.fields.dueOn')}</FieldLabel>
        <fieldset disabled={disabled} className="contents">
          <DateInput
            id={`${id}-due`}
            value={dueOn ?? ''}
            onChange={(day) => onDueOn(day || null)}
            locale={locale}
            tokens={{
              day: t('openPoints.issue.fields.date.day'),
              month: t('openPoints.issue.fields.date.month'),
              year: t('openPoints.issue.fields.date.year'),
            }}
            data-testid="issue-due"
          />
        </fieldset>
      </Field>
    </div>
  )
}

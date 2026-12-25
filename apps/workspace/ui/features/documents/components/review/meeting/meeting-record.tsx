'use client'

import { useRef, useState, type JSX } from 'react'
import { CalendarDays, ChevronDown, CornerDownRight, UserRound } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { useLocale, useTranslations } from '@/i18n'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import type { AnnotationView } from '@/lib/annotations/types'
import { formatShortDay } from '@/lib/format'
import { isOfficeOnly } from '@/lib/review-meetings/walk'
import type { ReviewMeeting } from '../../../hooks/use-review-meeting'
import { raiserOf } from '../../../lib/review-balls'

const NOBODY = ''

type Item = Pick<
  AnnotationView,
  'id' | 'status' | 'authorKind' | 'createdBy' | 'createdByName' | 'acceptedBy' | 'assigneeUserId' | 'assigneeName' | 'dueOn'
> &
  Partial<Pick<AnnotationView, 'sharedWith'>>

export function MeetingRecord({
  meeting,
  annotation,
  me,
  onNext,
}: {
  meeting: Pick<ReviewMeeting, 'meeting' | 'hiding' | 'record' | 'recordOf'>
  annotation: Item
  me: string | null
  onNext?: () => void
}): JSX.Element | null {
  const t = useTranslations(reviewMeetingsCopy)
  const { locale } = useLocale()
  const current = meeting.meeting
  const earlier = meeting.recordOf(annotation.id)
  const [decision, setDecision] = useState(earlier?.decision ?? '')
  const [assignee, setAssignee] = useState<string>(annotation.assigneeUserId ?? NOBODY)
  const [dueOn, setDueOn] = useState<string>(annotation.dueOn ?? '')
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const dateRef = useRef<HTMLInputElement | null>(null)
  if (!current || (annotation.status !== 'open' && annotation.status !== 'proposed')) return null
  if (meeting.hiding && isOfficeOnly(annotation)) {
    return <p className="text-muted-foreground text-xs">{t('record.officeOnly')}</p>
  }
  const people = current.people.some((person) => person.personId === annotation.assigneeUserId) || !annotation.assigneeUserId
    ? current.people
    : [
        ...current.people,
        { personId: annotation.assigneeUserId, name: annotation.assigneeName ?? annotation.assigneeUserId, label: null, external: false, present: false },
      ]
  const nameOf = (personId: string) => {
    const person = people.find((candidate) => candidate.personId === personId)
    if (!person) return personId
    return personId === me ? t('record.you', { name: person.name }) : person.name
  }
  const raiser = raiserOf(annotation)
  const absentRaiser = raiser && raiser !== assignee ? current.people.find((person) => person.personId === raiser && !person.present) : undefined

  const submit = async (close: boolean) => {
    setState('sending')
    try {
      await meeting.record({
        annotationId: annotation.id,
        decision: decision.trim() || null,
        assigneeUserId: assignee || null,
        dueOn: dueOn || null,
        ...(close && { close: true as const }),
      })
      setState('idle')
      onNext?.()
    } catch {
      setState('failed')
    }
  }

  return (
    <section className="flex flex-col gap-2 pt-3" data-testid="meeting-record">
      <label className="flex flex-col gap-1.5">
        <span className="text-muted-foreground text-xs font-medium">{t('record.label')}</span>
        <Textarea
          value={decision}
          onChange={(event) => setDecision(event.target.value)}
          placeholder={t('record.placeholder')}
          maxLength={2000}
          rows={2}
          className="min-h-10 resize-none text-sm"
          data-testid="meeting-record-decision"
        />
      </label>
      <div className="-ml-2 flex flex-wrap items-center gap-0.5">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2 font-normal pointer-coarse:h-11"
              aria-label={t('record.assignee')}
              data-attr="meeting-record-assignee"
              data-testid="meeting-record-assignee"
            >
              <UserRound className="size-3.5" aria-hidden />
              {assignee ? nameOf(assignee) : t('record.nobody')}
              <ChevronDown className="size-3" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuRadioGroup value={assignee} onValueChange={setAssignee}>
              <DropdownMenuRadioItem value={NOBODY} data-attr="meeting-record-assignee-pick">
                {t('record.nobody')}
              </DropdownMenuRadioItem>
              {people.map((person) => (
                <DropdownMenuRadioItem key={person.personId} value={person.personId} data-attr="meeting-record-assignee-pick">
                  <span className="min-w-0 flex-1 truncate">{nameOf(person.personId)}</span>
                  {person.label && <span className="text-muted-foreground ml-2 text-xs">{person.label}</span>}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="relative inline-flex">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 font-normal pointer-coarse:h-11"
            aria-label={t('record.due')}
            onClick={() => dateRef.current?.showPicker?.()}
            data-attr="meeting-record-due"
          >
            <CalendarDays className="size-3.5" aria-hidden />
            {dueOn ? formatShortDay(dueOn, locale) : t('record.noDue')}
            <ChevronDown className="size-3" aria-hidden />
          </Button>
          <input
            ref={dateRef}
            type="date"
            aria-label={t('record.due')}
            value={dueOn}
            onChange={(event) => setDueOn(event.target.value)}
            className="pointer-events-none absolute inset-0 opacity-0"
            tabIndex={-1}
            data-testid="meeting-record-due"
          />
        </span>
      </div>
      {absentRaiser && (
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs" data-testid="meeting-record-absent-raiser">
          <CornerDownRight className="size-3 shrink-0" aria-hidden />
          {t('record.absentRaiser', { name: absentRaiser.name })}
        </p>
      )}
      <Arrival>
        {state === 'failed' && (
          <p role="alert" className="text-destructive text-xs">
            {t('record.failed')}
          </p>
        )}
      </Arrival>
      <div className="flex items-center gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          disabled={state === 'sending'}
          onClick={() => void submit(true)}
          data-attr="meeting-record-close"
          data-testid="meeting-record-close"
        >
          {t('record.close')}
        </Button>
        <Button
          type="button"
          className="ml-auto"
          disabled={state === 'sending'}
          onClick={() => void submit(false)}
          data-attr="meeting-record-submit"
          data-testid="meeting-record-submit"
        >
          {onNext ? t('record.recordNext') : t('record.record')}
        </Button>
      </div>
    </section>
  )
}

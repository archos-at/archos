'use client'

import { useState, type JSX } from 'react'
import { AvatarStack } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useLocale, useTranslations } from '@/i18n'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import { formatShortDay } from '@/lib/format'
import type { MeetingPersonView, MeetingView } from '@/lib/review-meetings/wire'
import type { ReviewMeeting } from '../../../hooks/use-review-meeting'

export const absentNames = (people: readonly MeetingPersonView[]): string =>
  people
    .filter((person) => !person.present)
    .map((person) => person.label ?? person.name)
    .join(', ')

export function MeetingStatus({ meeting }: { meeting: Pick<MeetingView, 'day' | 'sheets'> }): JSX.Element {
  const t = useTranslations(reviewMeetingsCopy)
  const { locale } = useLocale()
  const day = formatShortDay(meeting.day, locale)
  return (
    <span className="text-muted-foreground truncate text-sm" data-testid="meeting-status">
      {meeting.sheets.length > 1 ? t('header.status', { day }) : t('header.statusOne', { day })}
    </span>
  )
}

export function MeetingPeople({ meeting }: { meeting: Pick<ReviewMeeting, 'meeting' | 'setPresent' | 'end'> }): JSX.Element | null {
  const t = useTranslations(reviewMeetingsCopy)
  const [state, setState] = useState<'idle' | 'saving' | 'ending' | 'failed-present' | 'failed-end'>('idle')
  const current = meeting.meeting
  if (!current) return null
  const here = current.people.filter((person) => person.present)
  const absent = absentNames(current.people)
  const toggle = async (personId: string, present: boolean) => {
    setState('saving')
    const next = current.people.filter((person) => (person.personId === personId ? present : person.present)).map((person) => person.personId)
    try {
      await meeting.setPresent(next)
      setState('idle')
    } catch {
      setState('failed-present')
    }
  }
  const end = async () => {
    setState('ending')
    try {
      await meeting.end()
      setState('idle')
    } catch {
      setState('failed-end')
    }
  }
  return (
    <div className="flex shrink-0 items-center gap-2" data-testid="meeting-people">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-9 gap-2 px-2 pointer-coarse:h-11"
            aria-label={t('header.who')}
            data-attr="meeting-people-open"
            data-testid="meeting-people-open"
          >
            <AvatarStack people={here.map((person) => ({ userId: person.personId, name: person.name }))} size="sm" max={4} />
            <span className="text-muted-foreground text-sm max-md:hidden">
              {absent ? t('header.hereAbsent', { count: here.length, names: absent }) : t('header.here', { count: here.length })}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>{t('header.who')}</DropdownMenuLabel>
          <p className="text-muted-foreground px-2 pb-2 text-xs">{t('header.whoHint')}</p>
          <DropdownMenuSeparator />
          {current.people.map((person) => (
            <DropdownMenuCheckboxItem
              key={person.personId}
              checked={person.present}
              disabled={state === 'saving' || state === 'ending' || person.personId === current.startedBy}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) => void toggle(person.personId, checked === true)}
              data-attr="meeting-person-present"
            >
              <span className="min-w-0 flex-1 truncate">{person.name}</span>
              {person.label && <span className="text-muted-foreground ml-2 text-xs">{person.label}</span>}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        type="button"
        variant="secondary"
        disabled={state === 'ending'}
        onClick={() => void end()}
        data-attr="meeting-end"
        data-testid="meeting-end"
      >
        {state === 'ending' ? t('header.ending') : t('header.end')}
      </Button>
      {(state === 'failed-present' || state === 'failed-end') && (
        <span role="alert" className="arrives text-destructive text-xs">
          {state === 'failed-end' ? t('header.endFailed') : t('header.whoFailed')}
        </span>
      )}
    </div>
  )
}

'use client'

import type { JSX, Ref } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { reminderOn } from '@/lib/annotations/due-day'
import { formatCalendarDay, formatRelativeTime, localCalendarDay } from '@/lib/format'
import { inboxTypePresentation, type WaitingOnView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import { namesOf, type UseWaitingOnResult } from '../hooks/use-waiting-on'

const ASKED_FOR: Readonly<Record<string, string>> = {
  annotationAssigned: 'task',
  documentReviewRequested: 'approval',
  drawingReviewRequested: 'review',
}

/** The last of the days given, once everyone who was asked has given one. */
function promisedDay(entry: WaitingOnView): string | null {
  const days = entry.people.map((person) => person.promisedFor ?? null)
  return days.every((day) => day !== null) ? (days.sort().at(-1) ?? null) : null
}

function WaitingOnEntry({ ref, entry, onRemind }: { ref?: Ref<HTMLLIElement>; entry: WaitingOnView; onRemind: (entry: WaitingOnView) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const who = namesOf(entry, t('inbox.unknownActor'))
  const asked = t(`inbox.waitingOn.for.${ASKED_FOR[inboxTypePresentation(entry.type)?.i18nKey ?? ''] ?? 'answer'}`)
  const late = entry.dueOn !== null && reminderOn(entry.dueOn, localCalendarDay()) === 'overdue'
  const promised = promisedDay(entry)
  const standing = promised
    ? t('inbox.waitingOn.promised', { day: formatCalendarDay(localCalendarDay(new Date(promised)), locale) })
    : late && entry.dueOn
      ? t('inbox.waitingOn.lateSince', { day: formatCalendarDay(entry.dueOn, locale) })
      : formatRelativeTime(entry.since, locale)
  return (
    <li ref={ref} className="flex items-start gap-3 py-2" data-testid="inbox-waiting-on-entry">
      <div className="min-w-0 flex-1">
        <Link href={entry.href} className="line-clamp-2 leading-snug underline-offset-4 hover:underline">
          {entry.excerpt ?? entry.subject ?? asked}
        </Link>
        <p className="text-muted-foreground text-sm leading-5">
          {who}, <span className={cn(late && !promised && 'text-error')}>{standing}</span>
        </p>
      </div>
      {entry.canRemind && (
        <Button size="sm" variant="secondary" onClick={() => onRemind(entry)} aria-label={t('inbox.waitingOn.remindLabel', { who })} data-testid="inbox-remind" data-attr="inbox-remind">
          {t('inbox.waitingOn.remind')}
        </Button>
      )}
      {!entry.canRemind && !promised && <span className="arrives text-muted-foreground shrink-0 text-sm leading-5">{t(entry.external ? 'inbox.waitingOn.guest' : 'inbox.waitingOn.remindedToday')}</span>}
    </li>
  )
}

export function InboxWaitingOn({ waiting, remind }: Pick<UseWaitingOnResult, 'waiting' | 'remind'>): JSX.Element {
  return (
    <ul data-testid="inbox-waiting-on">
      {waiting.map((entry) => (
        <WaitingOnEntry key={entry.id} entry={entry} onRemind={remind} />
      ))}
    </ul>
  )
}

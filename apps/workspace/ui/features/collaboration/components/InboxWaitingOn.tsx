'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { AvatarStack } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { reminderOn } from '@/lib/annotations/due-day'
import { formatCalendarDay, formatRelativeTime, localCalendarDay } from '@/lib/format'
import { inboxTypePresentation, type WaitingOnView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import { namesOf, type UseWaitingOnResult } from '../hooks/use-waiting-on'
import { InboxPartHeading } from './InboxPartHeading'

const ASKED_FOR: Readonly<Record<string, string>> = {
  annotationAssigned: 'task',
  documentReviewRequested: 'approval',
  drawingReviewRequested: 'review',
}

function WaitingOnEntry({ entry, onRemind }: { entry: WaitingOnView; onRemind: (entry: WaitingOnView) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const who = namesOf(entry, t('inbox.unknownActor'))
  const asked = t(`inbox.waitingOn.for.${ASKED_FOR[inboxTypePresentation(entry.type)?.i18nKey ?? ''] ?? 'answer'}`)
  const late = entry.dueOn !== null && reminderOn(entry.dueOn, localCalendarDay()) === 'overdue'
  const people = entry.people.map((person) => ({ userId: person.userId, name: person.name ?? t('inbox.unknownActor') }))
  return (
    <li className="flex items-start gap-3 py-3" data-testid="inbox-waiting-on-entry">
      <AvatarStack people={people} max={2} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-foreground truncate text-sm font-medium">{who}</p>
        <Link href={entry.href} className="text-foreground line-clamp-2 text-sm leading-snug underline-offset-4 hover:underline">
          {entry.excerpt ?? entry.subject ?? asked}
        </Link>
        <p className={cn('text-xs', late ? 'text-warning' : 'text-muted-foreground')}>
          {asked}
          {' · '}
          {late && entry.dueOn ? t('inbox.waitingOn.lateSince', { day: formatCalendarDay(entry.dueOn, locale) }) : formatRelativeTime(entry.since, locale)}
        </p>
      </div>
      {entry.canRemind ? (
        <Button size="sm" variant="secondary" onClick={() => onRemind(entry)} aria-label={t('inbox.waitingOn.remindLabel', { who })} data-testid="inbox-remind" data-attr="inbox-remind">
          {t('inbox.waitingOn.remind')}
        </Button>
      ) : (
        <span className="text-muted-foreground shrink-0 pt-0.5 text-xs">{t(entry.external ? 'inbox.waitingOn.guest' : 'inbox.waitingOn.remindedToday')}</span>
      )}
    </li>
  )
}

export function InboxWaitingOn({ waiting, loading, failed, remind }: UseWaitingOnResult): JSX.Element {
  const t = useTranslations(collaborationCopy)
  return (
    <section aria-labelledby="inbox-waiting-on" data-testid="inbox-waiting-on">
      <InboxPartHeading id="inbox-waiting-on" title={t('inbox.waitingOn.title')} count={waiting.length} />
      {loading ? (
        <Skeleton className="mt-3 h-16 w-full rounded-surface" />
      ) : waiting.length === 0 ? (
        <p className="text-muted-foreground text-pretty pt-2 text-sm leading-relaxed">{t(failed ? 'inbox.waitingOn.failed' : 'inbox.waitingOn.empty')}</p>
      ) : (
        <ul className="divide-base divide-y">
          {waiting.map((entry) => (
            <WaitingOnEntry key={entry.id} entry={entry} onRemind={remind} />
          ))}
        </ul>
      )}
    </section>
  )
}

'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Clock, UserRound } from 'lucide-react'
import { CommentPin } from '@/components/ui/comment-pin'
import { useHydrated } from '@/hooks/use-hydrated'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { CLAUSE_JOIN, formatCalendarDay, formatDate, localCalendarDay, officeDay } from '@/lib/format'
import { projectIssueHref, type ProjectIssueView } from '@/lib/project-issues/wire'
import { cn } from '@/lib/utils'
import { isPlainClick } from '@/shared/utils/plain-click'
import { markRowClassName } from '../review/mark-row'

export function IssueRow({ issue, viewerId, onOpen }: { issue: ProjectIssueView; viewerId: string | null; onOpen: () => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const hydrated = useHydrated()
  const overdue = issue.dueOn !== null && issue.dueOn < localCalendarDay()
  const mine = issue.assigneeUserId !== null && issue.assigneeUserId === viewerId
  const from = t('openPoints.issue.from', {
    name: issue.createdByName ?? t('openPoints.issue.someone'),
    date: hydrated ? formatDate(issue.createdAt, locale) : formatCalendarDay(officeDay(new Date(issue.createdAt)), locale),
  })
  const who = issue.assigneeName && (
    <span className="inline-flex min-w-0 items-center gap-0.5">
      <UserRound className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{issue.assigneeName}</span>
    </span>
  )
  const due = issue.dueOn && (
    <span className={cn('inline-flex items-center gap-0.5 whitespace-nowrap', overdue && 'text-warning font-medium')}>
      <Clock className="size-3" aria-hidden />
      {overdue ? t('review.overdue') : formatCalendarDay(issue.dueOn, locale)}
    </span>
  )
  return (
    <Link
      href={projectIssueHref(issue.projectId, issue.id)}
      onClick={(event) => {
        if (!isPlainClick(event)) return
        event.preventDefault()
        onOpen()
      }}
      className={markRowClassName()}
      data-testid="issue-row"
      data-attr="open-points-issue-open"
    >
      <span className="pt-0.5">
        <span className="sr-only">{`${t('openPoints.issue.number', { number: issue.number })}. `}</span>
        <CommentPin
          as="span"
          number={issue.number}
          color={mine || overdue ? 'var(--text-color-feedback-warning)' : 'var(--foreground)'}
          className={cn('bg-sheet text-foreground shadow-none', !mine && !overdue && 'border-[1.5px]')}
        />
      </span>
      <span className="min-w-0 max-w-[720px] flex-1">
        <span className="text-foreground line-clamp-2 text-sm leading-5">{issue.body}</span>
        <span className="text-muted-foreground block truncate text-xs max-sm:hidden">{from}</span>
        <span className="text-muted-foreground flex min-w-0 items-center text-xs sm:hidden">
          {who || due ? (
            <>
              {who}
              {who && due && <span aria-hidden className="whitespace-pre">{CLAUSE_JOIN}</span>}
              {due}
            </>
          ) : (
            <span className="truncate">{from}</span>
          )}
        </span>
      </span>
      <span className="text-muted-foreground ml-auto hidden shrink-0 items-start gap-4 pt-0.5 text-xs leading-5 sm:flex">
        <span className="flex w-36 min-w-0 justify-start">{who}</span>
        <span className="flex w-24 justify-end">{due}</span>
      </span>
    </Link>
  )
}

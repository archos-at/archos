'use client'

import type { JSX } from 'react'

import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { feedbackCopy } from '@/i18n/namespaces/feedback'
import type { SupportTicketStatus } from '@/lib/product-feedback/types'

export type FeedbackCaseState = 'awaiting' | 'done' | 'unknown' | Exclude<SupportTicketStatus, 'pending' | 'resolved'>

export function feedbackCaseState(status: SupportTicketStatus | null, teamSpokeLast = false): FeedbackCaseState {
  if (status === 'resolved') return 'done'
  if (status === 'pending' || teamSpokeLast) return 'awaiting'
  return status ?? 'unknown'
}

export function FeedbackCaseStatus({
  state,
  mine,
}: {
  state: FeedbackCaseState
  mine: boolean
}): JSX.Element {
  const t = useTranslations(feedbackCopy)
  const label =
    state === 'awaiting'
      ? mine
        ? t('threads.statuses.pending')
        : t('threads.officeStatuses.pending')
      : state === 'done'
        ? t('threads.statuses.resolved')
        : t(`threads.statuses.${state}`)
  const variant = state === 'awaiting' && mine ? 'default' : state === 'done' ? 'secondary' : 'outline'
  return (
    <Badge variant={variant} className="rounded-full px-2 py-0 leading-5" data-testid="feedback-case-status" data-state={state}>
      {label}
    </Badge>
  )
}

export function FeedbackScreenshots({
  urls,
  className,
}: {
  urls: readonly string[]
  className?: string
}): JSX.Element | null {
  const t = useTranslations(feedbackCopy)
  if (urls.length === 0) return null
  return (
    <ul className={cn('flex flex-wrap gap-2', className)} aria-label={t('dialog.screenshots.label')} data-testid="feedback-screenshot-list">
      {urls.map((url, index) => (
        <li key={url}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-visible:ring-ring block rounded-md focus-visible:ring-2 focus-visible:outline-none"
          >
            {/* oxlint-disable-next-line nextjs/no-img-element -- a session-authorised BFF route; the optimizer fetches without the reader's cookie */}
            <img
              src={url}
              alt={t('dialog.screenshots.alt', { number: index + 1 })}
              loading="lazy"
              className="bg-muted h-24 max-w-40 rounded-md border object-cover object-top"
            />
          </a>
        </li>
      ))}
    </ul>
  )
}

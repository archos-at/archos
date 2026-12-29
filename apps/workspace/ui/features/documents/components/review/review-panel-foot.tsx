'use client'

import { useState, type JSX } from 'react'
import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay } from '@/lib/format'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { raisedBy, raiserOf } from '../../lib/review-balls'

export interface ReviewMeetingActions {
  onStartMeeting?: () => void
  onCreateMinutes?: () => void
  /** The minutes a closed review ended with. */
  minutes?: { day: string; open: () => void } | null
}

/** What the reader marked done and has not sent yet, by who raised it: each goes back to them to confirm. */
export function doneToSend(annotations: readonly AnnotationView[], me: string | null): { to: string; name: string; count: number }[] {
  if (!me) return []
  const byRaiser = new Map<string, { to: string; name: string; count: number }>()
  for (const annotation of annotations) {
    if (annotation.status !== 'open' || annotation.doneBy !== me || !annotation.doneAt || annotation.sentAt) continue
    const to = raiserOf(annotation)
    if (!to || to === me) continue
    const entry = byRaiser.get(to) ?? { to, name: raisedBy(annotation)?.name ?? to, count: 0 }
    entry.count += 1
    byRaiser.set(to, entry)
  }
  return [...byRaiser.values()]
}

/** The panel's foot: the drafter sends what is done (v22); the office starts a meeting or writes the minutes. */
export function ReviewPanelFoot({ review, meeting = {} }: { review: DocumentReview; meeting?: ReviewMeetingActions }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [sending, setSending] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const current = review.round.review
  const sends = doneToSend(review.annotations, review.me)
  const send = async (to: string) => {
    setSending(to)
    setFailed(false)
    try {
      await review.round.send(to)
    } catch {
      setFailed(true)
    } finally {
      setSending(null)
    }
  }
  const actions = (): JSX.Element | null => {
    if (sends.length > 0) {
      return (
        <div className="flex shrink-0 flex-col items-start gap-2 px-4 pt-3 pb-4" data-testid="review-panel-foot">
          {sends.map((entry) => (
            <Button
              key={entry.to}
              type="button"
              size="sm"
              disabled={sending !== null}
              onClick={() => void send(entry.to)}
              data-attr="review-send-done"
              data-testid="review-send-done"
            >
              <Send className="size-3.5" aria-hidden />
              {t('review.foot.sendDone', { count: entry.count, name: entry.name })}
            </Button>
          ))}
          {failed && (
            <span role="alert" className="arrives text-destructive text-xs">
              {t('review.foot.sendFailed')}
            </span>
          )}
        </div>
      )
    }
    if (current?.closedAt) {
      if (!meeting.minutes) return null
      const { day, open } = meeting.minutes
      return (
        <div className="flex shrink-0 gap-2 px-4 pt-3 pb-4" data-testid="review-panel-foot">
          <Button type="button" variant="secondary" size="sm" onClick={open} data-attr="review-open-minutes">
            {t('review.foot.openMinutes', { day: formatShortDay(day, locale) })}
          </Button>
        </div>
      )
    }
    if (!current || !review.canAnnotate || (!meeting.onStartMeeting && !meeting.onCreateMinutes)) return null
    return (
      <div className="flex shrink-0 gap-2 px-4 pt-3 pb-4" data-testid="review-panel-foot">
        {meeting.onStartMeeting && (
          <Button type="button" variant="secondary" size="sm" onClick={meeting.onStartMeeting} data-attr="review-start-meeting">
            {t('review.foot.startMeeting')}
          </Button>
        )}
        {meeting.onCreateMinutes && (
          <Button type="button" variant="secondary" size="sm" onClick={meeting.onCreateMinutes} data-attr="review-create-minutes">
            {t('review.foot.createMinutes')}
          </Button>
        )}
      </div>
    )
  }
  return actions()
}

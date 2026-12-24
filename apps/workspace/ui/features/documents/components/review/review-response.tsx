'use client'

import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay } from '@/lib/format'
import { REVIEW_RESPONSES, type ReviewResponse } from '@/lib/drawing-reviews/roles'
import { cn } from '@/lib/utils'
import type { DocumentReview } from '../../hooks/use-document-review'

export const RESPONSE_BLOCK_ID = 'review-response'

/** Who owes a response to the revision gives it here, under the list (v10): one of three, then Submit. */
export function ReviewResponseBlock({ review }: { review: DocumentReview }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [choice, setChoice] = useState<ReviewResponse | null>(null)
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const current = review.round.review
  const owed = current && !current.closedAt && current.people.find((person) => person.personId === review.me && person.role === 'responds' && !person.response)
  if (!current || !owed) return null
  const number = current.revisionNumber ?? 0
  const title = current.dueOn
    ? t('review.response.yoursDue', { number, day: formatShortDay(current.dueOn, locale) })
    : t('review.response.yours', { number })
  const submit = async () => {
    if (!choice) return
    setState('sending')
    try {
      await review.round.respond({ response: choice })
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <section id={RESPONSE_BLOCK_ID} aria-label={title} className="shrink-0 px-4 pb-4" data-testid="review-response">
      <h3 className="text-muted-foreground pt-3 pb-2 text-xs font-medium">{title}</h3>
      <div role="radiogroup" aria-label={title} className="bg-card rounded-surface border py-1">
        {REVIEW_RESPONSES.map((response) => (
          <label key={response} className="flex h-9 cursor-pointer items-center gap-2.5 px-3 text-[13px] font-medium">
            <input
              type="radio"
              name="review-response"
              value={response}
              checked={choice === response}
              onChange={() => setChoice(response)}
              className={cn('accent-foreground size-4 shrink-0')}
              data-attr="review-response-choice"
            />
            {t(`review.response.choices.${response}`)}
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button type="button" size="sm" disabled={!choice || state === 'sending'} onClick={() => void submit()} data-attr="review-response-submit" data-testid="review-response-submit">
          {t('review.response.submit')}
        </Button>
        {state === 'failed' && (
          <span role="alert" className="arrives text-destructive text-xs">
            {t('review.response.failed')}
          </span>
        )}
      </div>
    </section>
  )
}

'use client'

import type { JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { FINDING_FILTERS, type FindingFilter } from '@/lib/annotations/finding'
import { isLive } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { FindingGlyph } from './finding-look'

export function FindingFilterBar({ review }: { review: DocumentReview }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const findings = review.annotations.filter((annotation) => annotation.finding)
  if (findings.length === 0) return null
  const metHidden =
    review.findingFilter === 'all'
      ? review.annotations.filter(
          (annotation) => annotation.finding === 'met' && (review.focus === 'closed' ? !isLive(annotation) : isLive(annotation))
        ).length
      : 0
  return (
    <div className="flex flex-col gap-1 px-4 pb-3" data-testid="review-finding-filter">
      <Select value={review.findingFilter} onValueChange={(next) => review.setFindingFilter(next as FindingFilter)}>
        <SelectTrigger size="sm" className="w-full text-xs" aria-label={t('review.finding.filter')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FINDING_FILTERS.map((option) => (
            <SelectItem key={option} value={option} data-testid={`review-finding-filter-${option}`}>
              <span className="inline-flex items-center gap-1.5">
                {option !== 'all' && <FindingGlyph finding={option} />}
                {t(`review.finding.filters.${option}`)}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Arrival>
        {metHidden > 0 && (
          <button
            type="button"
            data-attr="review-finding-show-met"
            data-testid="review-finding-met-hidden"
            className="text-muted-foreground hover:text-foreground self-start text-[11px] underline underline-offset-2"
            onClick={() => review.setFindingFilter('met')}
          >
            {t('review.finding.metHidden', { count: metHidden })}
          </button>
        )}
      </Arrival>
    </div>
  )
}

export function NoSuchFindings(): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center" data-testid="review-empty">
      <p className="text-foreground text-sm font-medium">{t('review.finding.emptyTitle')}</p>
      <p className="text-muted-foreground mt-1 text-xs leading-5">{t('review.finding.emptyBody')}</p>
    </div>
  )
}

'use client'

import { Check, Info } from 'lucide-react'
import type { JSX } from 'react'
import { Toggletip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { ComparisonView } from '@/lib/drawing-reviews/changes-wire'
import type { Translator } from '@/i18n/translate'
import { detectsFrom, differencesOf, axisSpan } from '../../../lib/revision-changes'

const number = (value: number, locale: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)

/** "Aligned on grid 1–7 and A–D. Detects shifts from 10 cm. Title block excluded.": how the two revisions were laid on each other. */
export function alignmentWords(t: Translator, comparison: ComparisonView, locale: string, pickedByName: string | null, leftOut = 0): string[] {
  const words: string[] = []
  if (comparison.alignedBy === 'points') {
    words.push(pickedByName ? t('review.revisionChanges.tip.alignedByPoints', { name: pickedByName }) : t('review.revisionChanges.tip.alignedByPointsPlain'))
  } else {
    const { numbers, letters } = axisSpan(comparison.grid)
    if (numbers && letters) words.push(t('review.revisionChanges.tip.alignedOnAxes', { numbers, letters }))
    else if (numbers || letters) words.push(t('review.revisionChanges.tip.alignedOnAxesOne', { axes: numbers ?? letters ?? '' }))
    else words.push(t('review.revisionChanges.tip.alignedOnLabels', { count: comparison.anchors ?? 0 }))
  }
  if (comparison.maxDeviationMm !== null && comparison.maxDeviationMm > 0) {
    words.push(t('review.revisionChanges.tip.deviation', { mm: number(comparison.maxDeviationMm, locale) }))
  }
  const detects = detectsFrom(comparison)
  if (detects) {
    const key = detects.unit === 'cm' ? 'detectsCm' : detects.unit === 'm' ? 'detectsM' : 'detectsPaper'
    words.push(t(`review.revisionChanges.tip.${key}`, { value: number(detects.value, locale) }))
  }
  if (comparison.titleBlockExcluded) words.push(t('review.revisionChanges.tip.titleBlockExcluded'))
  if (comparison.notCompared.length > 0) words.push(t('review.revisionChanges.tip.notCompared'))
  if (leftOut > 0) words.push(t('review.revisionChanges.tip.leftOut', { count: leftOut }))
  return words
}

/** "31 differences · line weights and colours not compared ⓘ" under the review's title (v11); after two picked points, how well they hold (v20). */
export function DifferencesLine({ comparisons, pickedByName }: { comparisons: readonly ComparisonView[]; pickedByName: string | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const aligned = comparisons.filter((row) => row.state === 'aligned')
  const first = aligned[0]
  if (!first) return null
  const { differences, leftOut } = differencesOf(aligned)
  const byPoints = aligned.find((row) => row.alignedBy === 'points')
  return (
    <div className="flex flex-col gap-1 px-4" data-testid="revision-differences">
      <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
        {t('review.revisionChanges.differences', { count: differences })}
        <Toggletip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={t('review.revisionChanges.differencesExplain')}
              data-attr="review-differences-explain"
              className="hover:text-foreground touch-target rounded-inline focus-visible:ring-ring/60 inline-flex size-4 shrink-0 items-center justify-center outline-none focus-visible:ring-2"
            >
              <Info className="size-3" aria-hidden />
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-80" data-testid="revision-differences-tip">
            {alignmentWords(t, first, locale, pickedByName, leftOut).join(' ')}
          </TooltipContent>
        </Toggletip>
      </span>
      {byPoints && byPoints.maxDeviationMm !== null && (
        <span className="text-muted-foreground inline-flex items-center gap-1 text-xs" data-testid="revision-aligned-by-points">
          <Check className="size-3 shrink-0" strokeWidth={2.4} aria-hidden />
          {t('review.revisionChanges.failed.aligned', { mm: number(byPoints.maxDeviationMm, locale) })}
        </span>
      )}
    </div>
  )
}

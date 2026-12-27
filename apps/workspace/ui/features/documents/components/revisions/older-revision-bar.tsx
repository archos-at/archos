'use client'

import type { JSX } from 'react'
import { Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { issuedDay } from '../../lib/sheet-revisions'

/** At the top of the stage while an older revision is open: which one, and the way back to the current one (v7). */
export function OlderRevisionBar({
  revision,
  currentNumber,
  onBack,
}: {
  revision: Pick<SheetRevision, 'number' | 'titleBlock' | 'uploadedAt'>
  currentNumber: number
  onBack: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy, 'review.revisions.older')
  const { locale } = useLocale()
  const issued = issuedDay(revision)
  const vars = { number: revision.number, day: formatShortDay(issued.day, locale, localCalendarDay()), current: currentNumber }
  return (
    <div
      className="arrives bg-popover pointer-events-auto flex min-h-11 max-w-full items-center gap-2 rounded-surface py-1.5 pr-2 pl-3.5 text-xs font-medium shadow-md"
      role="status"
      data-testid="review-older-revision"
    >
      <Info className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">{issued.printed ? t('viewingIssued', vars) : t('viewingUploaded', vars)}</span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="ml-1 h-7 shrink-0 px-2.5 text-xs pointer-coarse:h-11"
        onClick={onBack}
        data-attr="review-revision-back"
        data-testid="review-revision-back"
      >
        {t('back', { number: currentNumber })}
      </Button>
    </div>
  )
}

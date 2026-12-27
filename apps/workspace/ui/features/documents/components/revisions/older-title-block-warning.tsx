'use client'

import type { JSX } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import type { OlderTitleBlock, TitleBlockReading } from '@/lib/documents/sheet-revisions-wire'

/** Before an older file lands as the next revision: what its title block reads, against the current revision's (v13). */
export function OlderTitleBlockWarning({
  older,
  busy = false,
  onUploadAnyway,
  onCancel,
}: {
  older: OlderTitleBlock
  busy?: boolean
  onUploadAnyway: () => void
  onCancel: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy, 'review.revisions.warning')
  const { locale } = useLocale()
  const today = localCalendarDay()
  const say = (reading: TitleBlockReading, withIssued: boolean) =>
    [reading.code, reading.issuedOn ? (withIssued ? t('issued', { day: formatShortDay(reading.issuedOn, locale, today) }) : formatShortDay(reading.issuedOn, locale, today)) : null]
      .filter(Boolean)
      .join(', ')
  const file = say(older.file, true)
  const current = say(older.current, false)
  return (
    <div className="bg-popover pointer-events-auto w-[min(25rem,calc(100vw-2rem))] rounded-surface p-3 shadow-md" role="alertdialog" aria-labelledby="older-title-block" data-testid="review-older-file">
      <p id="older-title-block" className="text-foreground text-xs">
        <TriangleAlert className="text-warning mr-1 inline size-3 align-[-2px]" aria-hidden />
        {older.current.number === null ? t('bodyNoNumber', { file, current }) : t('body', { file, number: older.current.number, current })}
      </p>
      <div className="mt-2.5 flex gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-7 px-2.5 text-xs pointer-coarse:h-11"
          disabled={busy}
          onClick={onUploadAnyway}
          data-attr="review-revision-upload-anyway"
          data-testid="review-revision-upload-anyway"
        >
          {t('anyway')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2.5 text-xs pointer-coarse:h-11"
          disabled={busy}
          onClick={onCancel}
          data-attr="review-revision-upload-cancel"
          data-testid="review-revision-upload-cancel"
        >
          {t('cancel')}
        </Button>
      </div>
    </div>
  )
}

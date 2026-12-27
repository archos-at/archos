'use client'

import type { JSX } from 'react'
import { Check, TriangleAlert } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Where the upload of the next revision stands, as the top of the stage says it. */
export type RevisionUploadNote =
  | { kind: 'uploading' }
  /** `day` is the upload's day, `reviewDueOn` the open review's last day when one runs; both YYYY-MM-DD. */
  | { kind: 'uploaded'; number: number; day: string; reviewDueOn: string | null; staleDraft?: number | null }
  | { kind: 'unchanged'; number: number }
  | { kind: 'failed' }

/** "✓ Revision 4 uploaded · 15 Dec. Review runs until 22 Dec." right after the drafter uploaded the next revision (v22). */
export function RevisionUploadedToast({ note }: { note: RevisionUploadNote }): JSX.Element {
  const t = useTranslations(filesCopy, 'review.revisions.receipt')
  const { locale } = useLocale()
  const today = localCalendarDay()
  const day = (value: string) => formatShortDay(value, locale, today)
  const text =
    note.kind === 'uploading'
      ? t('uploading')
      : note.kind === 'failed'
        ? t('failed')
        : note.kind === 'unchanged'
          ? t('unchanged', { number: note.number })
          : [
              t('uploaded', { number: note.number, day: day(note.day) }),
              note.reviewDueOn ? t('runsUntil', { day: day(note.reviewDueOn) }) : null,
              note.staleDraft ? t('draftGoesStale', { draft: note.staleDraft }) : null,
            ]
              .filter(Boolean)
              .join(' ')
  return (
    <p
      className={cn(
        'bg-popover flex min-h-11 max-w-full items-center gap-2 rounded-surface px-3.5 py-1.5 text-xs font-medium shadow-md',
        note.kind === 'failed' ? 'text-destructive' : 'text-foreground'
      )}
      role={note.kind === 'failed' ? 'alert' : 'status'}
      data-testid="review-revision-uploaded"
      data-kind={note.kind}
    >
      {note.kind === 'uploading' ? (
        <Spinner size="xs" />
      ) : note.kind === 'failed' ? (
        <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
      ) : (
        <Check className="text-muted-foreground size-3.5 shrink-0" strokeWidth={2.4} aria-hidden />
      )}
      <span className="min-w-0">{text}</span>
    </p>
  )
}

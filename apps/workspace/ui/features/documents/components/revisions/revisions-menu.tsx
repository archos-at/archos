'use client'

import type { JSX } from 'react'
import { Check, ChevronDown, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatMoment, formatShortDay, localCalendarDay } from '@/lib/format'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { broughtLine, issuedDay, reviewLine } from '../../lib/sheet-revisions'

export interface RevisionsMenuProps {
  revisions: readonly SheetRevision[] | null
  failed?: boolean
  shownNumber: number | null
  onOpen: (versionId: string) => void
  /** Opens the lens on what changed since that revision. */
  onCompare?: (revision: SheetRevision) => void
  comparesWith?: number | null
  /** Picks a file to upload as the next revision; absent without the right to write. */
  onUpload?: () => void
  onOpenChange?: (open: boolean) => void
}

/** "Revision 4 ▾" in the header, and the sheet's revisions under it (v14). */
export function RevisionsMenu({ revisions, failed = false, shownNumber, onOpen, onCompare, comparesWith = null, onUpload, onOpenChange }: RevisionsMenuProps): JSX.Element | null {
  const t = useTranslations(filesCopy, 'review.revisions')
  const { locale } = useLocale()
  const today = localCalendarDay()
  const day = (value: string) => formatShortDay(value, locale, today)
  const oldest = revisions?.reduce((low, revision) => Math.min(low, revision.number), Infinity) ?? null
  if (shownNumber === null) return null
  return (
    <DropdownMenu modal={false} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-foreground h-8 shrink-0 gap-1 px-2 text-base font-normal pointer-coarse:h-11"
          data-attr="review-revisions-open"
          data-testid="review-revisions-open"
        >
          {t('chip', { number: shownNumber })}
          <ChevronDown className="text-muted-foreground size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[min(29rem,calc(100vw-2rem))]" data-testid="review-revisions">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-medium">{t('title')}</DropdownMenuLabel>
        {revisions === null ? (
          <p className="text-muted-foreground px-2.5 py-2 text-xs" role={failed ? 'alert' : 'status'}>
            {failed ? t('failed') : t('loading')}
          </p>
        ) : (
          revisions.map((revision) => (
            <RevisionRow
              key={revision.versionId}
              day={day}
              revision={revision}
              shown={revision.number === shownNumber}
              oldest={revision.number === oldest}
              onOpen={onOpen}
              onCompare={onCompare && !revision.current && revision.number === comparesWith ? onCompare : undefined}
            />
          ))
        )}
        {onUpload && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onUpload} className="gap-2 pl-1" data-attr="review-revision-upload" data-testid="review-revision-upload">
              <span className="grid w-4 place-items-center" aria-hidden>
                <Upload className="size-3.5" />
              </span>
              {t('upload')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RevisionRow({
  day,
  revision,
  shown,
  oldest,
  onOpen,
  onCompare,
}: {
  day: (value: string) => string
  revision: SheetRevision
  shown: boolean
  oldest: boolean
  onOpen: (versionId: string) => void
  onCompare?: (revision: SheetRevision) => void
}): JSX.Element {
  const t = useTranslations(filesCopy, 'review.revisions')
  const { locale } = useLocale()
  const issued = issuedDay(revision)
  const uploaded = formatMoment(revision.uploadedAt, locale)
  const head = [
    issued.printed ? t('issued', { day: day(issued.day) }) : t('uploaded', { day: uploaded }),
    revision.titleBlock.code ? t('code', { code: revision.titleBlock.code }) : null,
  ].filter(Boolean)
  const review = reviewLine(revision.review)
  const who = [
    issued.printed
      ? revision.uploadedByName
        ? t('uploadedAtBy', { day: uploaded, name: revision.uploadedByName })
        : t('uploaded', { day: uploaded })
      : revision.uploadedByName
        ? t('uploadedBy', { name: revision.uploadedByName })
        : null,
    review.kind === 'until'
      ? t('reviewUntil', { day: day(review.day) })
      : review.kind === 'closed'
        ? t('reviewClosed', { day: day(review.day) })
        : review.kind === 'open'
          ? t('reviewOpen')
          : t('noReview'),
  ].filter(Boolean)
  const brought = broughtLine(revision, oldest)
  const what = brought.firstIssue
    ? [t('firstIssue')]
    : [
        brought.note,
        brought.changes > 0 ? t('changes', { count: brought.changes }) : null,
        brought.correctionsDone > 0 ? t('correctionsDone', { count: brought.correctionsDone }) : null,
      ].filter(Boolean)
  return (
    <div className="group/revision relative flex flex-col" data-testid="review-revision-row" data-current={revision.current || undefined}>
      <DropdownMenuItem
        onSelect={() => onOpen(revision.versionId)}
        aria-current={shown ? 'true' : undefined}
        className="items-start gap-2 py-1.5 pr-2 pl-1"
        data-attr="review-revision-open"
        data-testid="review-revision-open"
      >
        <span className="text-foreground grid h-6 w-4 shrink-0 place-items-center" aria-hidden>
          {shown && <Check className="text-foreground size-3.5" strokeWidth={2.4} />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex h-6 min-w-0 items-center gap-1.5">
            <span className="text-name shrink-0">{t('chip', { number: revision.number })}</span>
            <span className="text-muted-foreground truncate">{`· ${head.join(' · ')}`}</span>
          </span>
          <span className="text-meta text-muted-foreground truncate">{who.join(' · ')}</span>
          {what.length > 0 && <span className="text-meta text-muted-foreground truncate">{what.join(' · ')}</span>}
        </span>
      </DropdownMenuItem>
      {onCompare && (
        <DropdownMenuItem
          onSelect={() => onCompare(revision)}
          className="bg-popover absolute top-1.5 right-2 h-6 rounded-control px-2 text-xs opacity-0 shadow-sm group-hover/revision:opacity-100 focus:opacity-100 pointer-coarse:static pointer-coarse:mx-2 pointer-coarse:mb-1 pointer-coarse:h-11 pointer-coarse:opacity-100"
          data-attr="review-revision-compare"
          data-testid="review-revision-compare"
        >
          {t('compare', { number: revision.number })}
        </DropdownMenuItem>
      )}
    </div>
  )
}

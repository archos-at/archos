'use client'

import { ChevronRight } from 'lucide-react'
import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'

/** The last row of "Waiting on you" while the lens is on (v11): the open work the revision did not touch, counted, one press away. */
export function AlsoWaitingRow({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (count === 0) return null
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      data-attr="review-also-waiting-toggle"
      data-testid="review-also-waiting"
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 flex min-h-11 w-full items-center gap-2 px-4 text-left text-[13px] focus-visible:ring-2"
    >
      <ChevronRight className={cn('size-4 shrink-0 transition-transform duration-quick ease-out motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
      {t('review.revisionChanges.alsoWaiting', { count })}
    </button>
  )
}

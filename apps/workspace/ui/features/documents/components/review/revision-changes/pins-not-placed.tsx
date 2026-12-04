'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

/** On the sheet while a revision could not be aligned (v20): nothing it found is pinned until it is. */
export function PinsNotPlaced({ number }: { number: number | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (!number) return null
  return (
    <span className="bg-sheet text-muted-foreground border-border rounded-control border px-2.5 py-1 text-xs shadow-xs" role="status" data-testid="revision-pins-not-placed">
      {t('review.revisionChanges.failed.pinsNotPlaced', { number })}
    </span>
  )
}

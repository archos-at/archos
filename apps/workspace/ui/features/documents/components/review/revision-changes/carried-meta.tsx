'use client'

import { TriangleAlert } from 'lucide-react'
import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { CarriedMeta } from '../../../lib/revision-changes'

/** What the new revision did at an annotation that asked for a change, on its row (v3): "done · changed here", "not found" with Place again. */
export function CarriedMetaLine({ meta, onPlaceAgain }: { meta: CarriedMeta; onPlaceAgain?: () => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const words = t(`review.revisionChanges.carried.${meta.key}`, meta.values)
  return (
    <span className="inline-flex min-w-0 items-center gap-2" data-testid="review-row-carried" data-carried={meta.key}>
      {meta.tone === 'warning' ? (
        <span className="text-warning inline-flex items-center gap-1">
          <TriangleAlert className="size-3 shrink-0" aria-hidden />
          {words}
        </span>
      ) : (
        <span className="truncate">{words}</span>
      )}
      {meta.placeAgain && onPlaceAgain && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onPlaceAgain()
          }}
          data-attr="review-carried-place-again"
          className="bg-desk text-foreground hover:bg-selected rounded-inline focus-visible:ring-ring/60 inline-flex h-4 shrink-0 items-center px-1.5 text-[11px] font-medium outline-none focus-visible:ring-2 pointer-coarse:h-11"
        >
          {t('review.revisionChanges.carried.placeAgain')}
        </button>
      )}
    </span>
  )
}

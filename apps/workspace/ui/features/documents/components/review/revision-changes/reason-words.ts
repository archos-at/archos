'use client'

import { useCallback } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { PRODUCT_NAME } from '@/lib/brand'
import type { ComparisonReasonView, RevisionFactsView } from '@/lib/drawing-reviews/changes-wire'

/** Why a page could not be aligned, in words naming the revision that side is. */
export function useReasonWords(revision: Pick<RevisionFactsView, 'number' | 'olderNumber'> | null): (reason: ComparisonReasonView) => string {
  const t = useTranslations(filesCopy)
  return useCallback(
    (reason: ComparisonReasonView) => {
      const side = reason.side === 'older' ? revision?.olderNumber : reason.side === 'newer' ? revision?.number : null
      return t(`review.revisionChanges.failed.reasons.${reason.reason}`, {
        revision: side ?? '',
        count: reason.count ?? 0,
        product: PRODUCT_NAME,
      })
    },
    [t, revision?.number, revision?.olderNumber]
  )
}

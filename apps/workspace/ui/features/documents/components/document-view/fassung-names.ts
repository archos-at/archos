'use client'

import { useCallback } from 'react'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import type { FileItem } from '../../file-types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { fassungName, type FassungName } from '../../lib/revision-change-list'
import type { PlanChanges } from './use-plan-changes'

export const indexOf = (revision: SheetRevision | null | undefined): string | null => revision?.titleBlock.code ?? null

export function useFassungWords(): (name: FassungName) => string | null {
  const t = useTranslations(documentChangesCopy)
  return useCallback(
    (name: FassungName) =>
      name === null ? null : 'index' in name ? t('chip.index', { index: name.index }) : t('chip.revision', { number: name.number }),
    [t]
  )
}

/** The newest Fassung and the one it was compared with, each by its printed Index where one was read, else by its number. */
export function useComparedNames({
  file,
  review,
  summary,
}: {
  file: Pick<FileItem, 'revisionFacts'>
  review: Pick<DocumentReview, 'revisions' | 'revisionChanges'>
  summary: PlanChanges['summary']
}): { newer: string | null; older: string | null } {
  const words = useFassungWords()
  const { revisions } = review
  const facts = review.revisionChanges.changes?.revision ?? null
  const olderNumber = facts?.olderNumber ?? null
  const olderSheet = olderNumber === null ? null : revisions.revisions?.find((one) => one.number === olderNumber)
  return {
    newer: words(
      fassungName(
        indexOf(revisions.current) ?? file.revisionFacts?.revision ?? summary.declared.after,
        revisions.current?.number ?? facts?.number
      )
    ),
    older: words(fassungName(indexOf(olderSheet) ?? summary.declared.before, olderNumber)),
  }
}

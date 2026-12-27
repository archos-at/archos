'use client'

import { useCallback } from 'react'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { printedRevisionCode } from '@/lib/documents/revision-facts'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import type { FileItem } from '../../file-types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { useSheetRevisions } from '../../hooks/use-sheet-revisions'
import { revisionName, type ComparedSummary, type RevisionName } from '../../lib/revision-change-list'
import type { PlanChanges } from './use-plan-changes'

export const indexOf = (revision: SheetRevision | null | undefined): string | null => revision?.titleBlock.code ?? null

export function useRevisionWords(): (name: RevisionName) => string | null {
  const t = useTranslations(documentChangesCopy)
  return useCallback(
    (name: RevisionName) =>
      name === null ? null : 'index' in name ? t('chip.index', { index: name.index }) : t('chip.revision', { number: name.number }),
    [t]
  )
}

/** The newest Fassung and the one it was compared with, each by its printed Index where one was read, else by its number. */
export function useComparedNames({
  file,
  review,
  changes,
}: {
  file: Pick<FileItem, 'id' | 'revisionFacts'>
  review: Pick<DocumentReview, 'revisions' | 'revisionChanges'>
  changes: Pick<PlanChanges, 'pages' | 'summary'>
}): { newer: string | null; older: string | null } {
  const words = useRevisionWords()
  const { revisions } = review
  const { summary } = changes
  const facts = review.revisionChanges.changes?.revision ?? null
  const across = changes.pages.some((page) => page.comparison.olderDocumentId !== file.id)
  const olderNumber = facts?.olderNumber ?? null
  const olderSheet = across || olderNumber === null ? null : revisions.revisions?.find((one) => one.number === olderNumber)
  const newerNumber = across ? facts?.number : (revisions.current?.number ?? facts?.number)
  return {
    newer: words(
      revisionName(indexOf(revisions.current) ?? printedRevisionCode(file.revisionFacts?.revision) ?? summary.declared.after, newerNumber)
    ),
    older: words(revisionName(indexOf(olderSheet) ?? summary.declared.before, olderNumber)),
  }
}

/** What the comparison came to, in the chip's few words; null before there is one to speak of. */
export function useComparedWords(): (summary: ComparedSummary, older: string | null) => string | null {
  const t = useTranslations(documentChangesCopy)
  return useCallback(
    (summary: ComparedSummary, older: string | null) => {
      const { state, changes: count, declared, everythingCompared } = summary
      if (state === 'none') return null
      if (state === 'reading' || state === 'pending') return t(`chip.${state}`)
      if (state !== 'compared') return t(state === 'notCompared' && summary.broke ? 'chip.failed' : 'chip.notCompared')
      if (count > 0) return t(everythingCompared ? 'chip.changes' : 'chip.changesPartial', { count })
      if (!everythingCompared) return t('chip.nonePartial')
      if (declared.before && declared.after && declared.before !== declared.after) return t('chip.titleBlockOnly')
      return older ? t('chip.none', { name: older }) : t('chip.nonePlain')
    },
    [t]
  )
}

/** The Index printed on the document that replaced this one, read from that document's own Fassungen. */
export function useNewerIndex(documentId: string | null): string | null {
  const { revisions } = useSheetRevisions(documentId ?? '', { enabled: documentId !== null })
  return documentId === null ? null : indexOf(revisions?.find((revision) => revision.current))
}

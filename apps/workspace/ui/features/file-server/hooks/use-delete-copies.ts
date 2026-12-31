'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { undoToast } from '@/features/documents'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { CopiesToDelete } from '@/lib/file-server/wire'
import { formatDate } from '@/lib/format'
import type { DocumentBinRunView } from '@/lib/projects/document-bin-runs/types'
import { binCopies, restoreCopies } from '../lib/take-back'

export interface DeleteCopies {
  deleting: boolean
  deleteAll: (copies: CopiesToDelete) => Promise<void>
}

const countOf = (runs: readonly DocumentBinRunView[], which: 'binned' | 'restored'): number => runs.reduce((sum, run) => sum + run[which].length, 0)

/** Puts the copies of all projects into the bin at once, and back again. */
export function useDeleteCopies(onChanged: () => unknown): DeleteCopies {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [deleting, setDeleting] = useState(false)

  const working = async (words: string, work: (toastId: string | number) => Promise<void>): Promise<void> => {
    setDeleting(true)
    try {
      await work(toast.loading(words))
    } finally {
      setDeleting(false)
      notifyDocumentsChanged()
      void onChanged()
    }
  }

  const undo = (runs: readonly DocumentBinRunView[]): Promise<void> => {
    const count = countOf(runs, 'binned')
    return working(t('bulkDelete.restoring', { count }), async (id) => {
      const restored = countOf(await restoreCopies(runs), 'restored')
      if (restored === 0) toast.error(t('bulkDelete.restoreError'), { id })
      else {
        toast.success(t('bulkDelete.restored', { count: restored }), { id })
        if (restored < count) toast.error(t('bulkDelete.restoreFailed', { count: count - restored }))
      }
    })
  }

  const deleteAll = ({ projects }: CopiesToDelete): Promise<void> => {
    const groups = projects.map(({ documentIds }) => documentIds)
    const count = groups.flat().length
    return working(t('bulkDelete.working', { count }), async (id) => {
      const runs = await binCopies(groups)
      const binned = countOf(runs, 'binned')
      const until = runs.flatMap(({ restorableUntil }) => restorableUntil ?? []).toSorted()[0]
      if (binned === 0) toast.error(t('bulkDelete.error'), { id })
      else {
        toast.success(t('bulkDelete.binned', { count: binned, date: until ? formatDate(until, locale) : '—' }), { id, ...undoToast(t('bulkDelete.undo'), () => undo(runs)) })
        if (binned < count) toast.error(t('bulkDelete.failed', { count: count - binned }))
      }
    })
  }

  return { deleting, deleteAll }
}

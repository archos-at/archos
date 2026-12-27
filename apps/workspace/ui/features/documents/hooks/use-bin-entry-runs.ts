'use client'

import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { DocumentShelf } from '@/lib/documents/shelf'
import { documentsRestored } from '../lib/restored-documents'
import { followBinEntryRun, startBinEntryRun } from '@/lib/projects/bin-entry-runs/client'
import type { BinEntryRunKind, BinEntryRunView, StartBinEntryRun } from '@/lib/projects/bin-entry-runs/types'

export interface BinEntryRuns {
  working: BinEntryRunKind | null
  restoreMany: (folderIds: readonly string[]) => Promise<void>
  emptyBin: (count: number) => Promise<void>
}

function shelfOfRun(shelf: DocumentShelf): Pick<StartBinEntryRun, 'scope' | 'projectId'> {
  return shelf.kind === 'project' ? { scope: 'project', projectId: shelf.projectId } : { scope: shelf.kind }
}

const WORKING_COPY: Record<BinEntryRunKind, string> = { restore: 'bin.restoringMany', purge: 'bin.emptying' }
const DONE_COPY: Record<BinEntryRunKind, string> = { restore: 'bin.restoredMany', purge: 'bin.emptied' }

export function useBinEntryRuns(shelf: DocumentShelf, onSettled: () => Promise<void> | void): BinEntryRuns {
  const t = useTranslations(filesCopy)
  const [working, setWorking] = useState<BinEntryRunKind | null>(null)

  const report = useCallback(
    (run: BinEntryRunView, toastId: string | number) => {
      const done = run.completed.length
      if (done > 0) toast.success(t(DONE_COPY[run.kind], { count: done }), { id: toastId })
      else toast.dismiss(toastId)
      const refused = run.refused.filter((refusal) => refusal.reason !== 'failed').length
      const failed = run.total - done - refused
      if (refused > 0) toast.error(t('bin.manyRefused', { count: refused }))
      if (failed > 0) toast.error(t('bin.manyFailed', { count: failed }))
    },
    [t]
  )

  const run = useCallback(
    async (kind: BinEntryRunKind, count: number, folderIds?: readonly string[]) => {
      setWorking(kind)
      const toastId = toast.loading(t(WORKING_COPY[kind], { count }))
      try {
        const started = await startBinEntryRun({ ...shelfOfRun(shelf), kind, ...(folderIds ? { folderIds: [...folderIds] } : {}) })
        report(await followBinEntryRun(started), toastId)
      } catch {
        toast.error(t('bin.manyError'), { id: toastId })
      } finally {
        setWorking(null)
        notifyDocumentsChanged()
        if (kind === 'restore') documentsRestored()
        await onSettled()
      }
    },
    [shelf, t, report, onSettled]
  )

  const restoreMany = useCallback((folderIds: readonly string[]) => run('restore', folderIds.length, folderIds), [run])
  const emptyBin = useCallback((count: number) => run('purge', count), [run])

  return { working, restoreMany, emptyBin }
}

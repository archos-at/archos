'use client'

import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatCalendarDate } from '@/lib/format'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { fetchDocumentBinRun, restoreDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/client'
import { isBinRunWorking, type DocumentBinRunView } from '@/lib/projects/document-bin-runs/types'
import type { FileItem } from '../file-types'

export const BIN_RUN_POLL_MS = 1500
const READ_FAILURES_TOLERATED = 5

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function followBinRun(run: DocumentBinRunView, wait: (ms: number) => Promise<void> = pause): Promise<DocumentBinRunView> {
  let current = run
  let failures = 0
  while (isBinRunWorking(current)) {
    await wait(BIN_RUN_POLL_MS)
    try {
      current = await fetchDocumentBinRun(current.id)
      failures = 0
    } catch (error) {
      failures += 1
      if (failures > READ_FAILURES_TOLERATED) throw error
    }
  }
  return current
}

export interface DocumentBinRunActions {
  binMany: (documentIds: readonly string[]) => Promise<void>
  isWorking: () => boolean
}

export function useDocumentBinRun(
  files: readonly FileItem[],
  setFiles: Dispatch<SetStateAction<FileItem[]>>,
  onSettled: () => void
): DocumentBinRunActions {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const working = useRef(0)
  const isWorking = useCallback(() => working.current > 0, [])
  const taken = useRef(new Map<string, FileItem>())
  const filesNow = useRef(files)
  useEffect(() => {
    filesNow.current = files
  }, [files])

  const putBack = useCallback(
    (ids: readonly string[]) => {
      const back = ids.flatMap((id) => {
        const file = taken.current.get(id)
        taken.current.delete(id)
        return file ? [file] : []
      })
      if (back.length === 0) return
      setFiles((prev) => {
        const shown = new Set(prev.map((file) => file.id))
        return [...prev, ...back.filter((file) => !shown.has(file.id))]
      })
    },
    [setFiles]
  )

  const settle = useCallback(() => {
    working.current -= 1
    notifyDocumentsChanged()
    onSettled()
  }, [onSettled])

  const undo = useCallback(
    async (run: DocumentBinRunView) => {
      working.current += 1
      const toastId = toast.loading(t('bulkDelete.restoring', { count: run.binned.length }))
      try {
        const done = await followBinRun(await restoreDocumentBinRun(run.id))
        putBack(done.restored)
        if (done.restored.length > 0) toast.success(t('bulkDelete.restored', { count: done.restored.length }), { id: toastId })
        else toast.dismiss(toastId)
        const failed = done.binned.length - done.restored.length
        if (failed > 0) toast.error(t('bulkDelete.restoreFailed', { count: failed }))
      } catch {
        toast.error(t('bulkDelete.restoreError'), { id: toastId })
      } finally {
        settle()
      }
    },
    [t, putBack, settle]
  )

  const report = useCallback(
    (run: DocumentBinRunView, toastId: string | number) => {
      const count = run.binned.length
      if (count === 0) toast.dismiss(toastId)
      else if (run.erases || !run.restorableUntil) toast.success(t('bulkDelete.erased', { count }), { id: toastId })
      else {
        toast.success(t('bulkDelete.binned', { count, date: formatCalendarDate(run.restorableUntil, locale) }), {
          id: toastId,
          action: { label: t('bulkDelete.undo'), onClick: () => void undo(run) },
        })
      }
      const refused = run.refused.filter((refusal) => refusal.reason !== 'failed').length
      const failed = run.total - count - refused
      if (refused > 0) toast.error(t('bulkDelete.refused', { count: refused }))
      if (failed > 0) toast.error(t('bulkDelete.failed', { count: failed }))
    },
    [t, locale, undo]
  )

  const binMany = useCallback(
    async (documentIds: readonly string[]) => {
      const ids = new Set(documentIds)
      for (const file of filesNow.current) if (ids.has(file.id)) taken.current.set(file.id, file)
      setFiles((prev) => prev.filter((file) => !ids.has(file.id)))
      working.current += 1
      const toastId = toast.loading(t('bulkDelete.working', { count: ids.size }))
      try {
        const run = await followBinRun(await startDocumentBinRun([...ids]))
        const binned = new Set(run.binned)
        putBack([...ids].filter((id) => !binned.has(id)))
        report(run, toastId)
      } catch {
        putBack([...ids])
        toast.error(t('bulkDelete.error'), { id: toastId })
      } finally {
        settle()
      }
    },
    [setFiles, t, putBack, report, settle]
  )

  return { binMany, isWorking }
}

'use client'

import { undoToast } from '../lib/last-undo'
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatCalendarDate } from '@/lib/format'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { fetchDocumentBinRun, restoreDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/client'
import { isBinRunWorking, type DocumentBinRunView } from '@/lib/projects/document-bin-runs/types'
import type { FileItem } from '../file-types'
import { documentIdsOf, folderIdsOf, type SelectionKey } from '../lib/selection-key'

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
  binMany: (keys: readonly SelectionKey[]) => Promise<void>
  isWorking: () => boolean
}

const binnedCount = (run: DocumentBinRunView) => run.binned.length + run.folders.binned.length
const restoredCount = (run: DocumentBinRunView) => run.restored.length + run.folders.restored.length
const refusedOf = (run: DocumentBinRunView) => [...run.refused, ...run.folders.refused]

export function useDocumentBinRun(
  files: readonly FileItem[],
  setFiles: Dispatch<SetStateAction<FileItem[]>>,
  onSettled: () => void,
  hideFolders: (folderIds: readonly string[]) => void = () => undefined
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
    async (run: DocumentBinRunView, mixed: boolean) => {
      const copy = mixed ? 'bulkDelete.mixed' : 'bulkDelete'
      working.current += 1
      const toastId = toast.loading(t(`${copy}.restoring`, { count: binnedCount(run) }))
      try {
        const done = await followBinRun(await restoreDocumentBinRun(run.id))
        putBack(done.restored)
        const restored = restoredCount(done)
        if (restored > 0) toast.success(t(`${copy}.restored`, { count: restored }), { id: toastId })
        else toast.dismiss(toastId)
        const failed = binnedCount(done) - restored
        if (failed > 0) toast.error(t(`${copy}.restoreFailed`, { count: failed }))
      } catch {
        toast.error(t('bulkDelete.restoreError'), { id: toastId })
      } finally {
        settle()
      }
    },
    [t, putBack, settle]
  )

  const report = useCallback(
    (run: DocumentBinRunView, toastId: string | number, mixed: boolean) => {
      const copy = mixed ? 'bulkDelete.mixed' : 'bulkDelete'
      const count = binnedCount(run)
      if (count === 0) toast.dismiss(toastId)
      else {
        const date = run.restorableUntil ? formatCalendarDate(run.restorableUntil, locale) : '—'
        toast.success(t(`${copy}.binned`, { count, date }), {
          id: toastId,
          ...(run.subpages > 0 ? { description: t('bulkDelete.subpagesAlong', { count: run.subpages }) } : {}),
          ...undoToast(t('bulkDelete.undo'), () => undo(run, mixed)),
        })
      }
      const refused = refusedOf(run).filter((refusal) => refusal.reason !== 'failed').length
      const failed = run.total - count - refused
      if (refused > 0) toast.error(t(`${copy}.refused`, { count: refused }))
      if (failed > 0) toast.error(t(`${copy}.failed`, { count: failed }))
    },
    [t, locale, undo]
  )

  const binMany = useCallback(
    async (keys: readonly SelectionKey[]) => {
      const ids = new Set(documentIdsOf(keys))
      const folderIds = folderIdsOf(keys)
      const mixed = folderIds.length > 0
      for (const file of filesNow.current) if (ids.has(file.id)) taken.current.set(file.id, file)
      setFiles((prev) => prev.filter((file) => !ids.has(file.id)))
      if (mixed) hideFolders(folderIds)
      working.current += 1
      const toastId = toast.loading(t(mixed ? 'bulkDelete.mixed.working' : 'bulkDelete.working', { count: ids.size + folderIds.length }))
      try {
        const run = await followBinRun(await startDocumentBinRun([...ids], folderIds))
        const binned = new Set(run.binned)
        putBack([...ids].filter((id) => !binned.has(id)))
        report(run, toastId, mixed)
      } catch {
        putBack([...ids])
        toast.error(t(mixed ? 'bulkDelete.mixed.error' : 'bulkDelete.error'), { id: toastId })
      } finally {
        settle()
      }
    },
    [setFiles, hideFolders, t, putBack, report, settle]
  )

  return { binMany, isWorking }
}

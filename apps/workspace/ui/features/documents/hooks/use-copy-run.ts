'use client'

import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { documentDisplayName } from '@/lib/documents/display-name'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import {
  fetchDocumentCopyRun,
  resolveDocumentCopyRun,
  startDocumentCopyRun,
  undoDocumentCopyRun,
} from '@/lib/projects/document-copy-runs/client'
import {
  isCopyRunWorking,
  removableCopies,
  type CopyChoice,
  type CopyRefusal,
  type DocumentCopyRunView,
} from '@/lib/projects/document-copy-runs/types'
import type { FileItem, FolderItem } from '../file-types'
import { undoAction } from '../lib/last-undo'
import { documentPathIn } from '../lib/folder-path-label'
import { moveConflictRow } from '../lib/name-conflict'
import type { AskNameConflicts } from './use-name-conflict-prompt'

export const COPY_RUN_POLL_MS = 1500
const READ_FAILURES_TOLERATED = 5

type Translate = ReturnType<typeof useTranslations>

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function followCopyRun(run: DocumentCopyRunView, wait: (ms: number) => Promise<void> = pause): Promise<DocumentCopyRunView> {
  let current = run
  let failures = 0
  while (isCopyRunWorking(current)) {
    await wait(COPY_RUN_POLL_MS)
    try {
      current = await fetchDocumentCopyRun(current.id)
      failures = 0
    } catch (error) {
      failures += 1
      if (failures > READ_FAILURES_TOLERATED) throw error
    }
  }
  return current
}

export function copyRefusalCopy(refused: readonly CopyRefusal[], t: Translate): string[] {
  const count = (reason: CopyRefusal['reason']) => refused.filter((refusal) => refusal.reason === reason).length
  const ifc = count('ifc_restricted')
  const readOnly = count('forbidden')
  const gone = count('gone')
  const held = count('held')
  const other = refused.length - ifc - readOnly - gone - held
  const messages: string[] = []
  if (ifc > 0) messages.push(t('folders.access.ifcRefused'))
  if (readOnly > 0) messages.push(t('copyRun.refusedReadOnly', { count: readOnly }))
  if (gone > 0) messages.push(t('copyRun.refusedGone', { count: gone }))
  if (held > 0) messages.push(t('copyRun.refusedHeld', { count: held }))
  if (other > 0) messages.push(t('copyRun.refusedFailed', { count: other }))
  return messages
}

export type CopyItems = (documentIds: readonly string[], folderId: string | null, folderName?: string) => Promise<number>

interface CopyRunOptions {
  files: readonly FileItem[]
  folders: readonly FolderItem[]
  askConflicts?: AskNameConflicts
  onSettled: () => void
}

export function useCopyRun({ files, folders, askConflicts, onSettled }: CopyRunOptions) {
  const t = useTranslations(filesCopy)
  const working = useRef(0)
  const isWorking = useCallback(() => working.current > 0, [])
  const filesNow = useRef(files)
  filesNow.current = files

  const folderLabel = useCallback(
    (folderId: string | null) => (folderId ? (folders.find((folder) => folder.id === folderId)?.name ?? '') : t('folders.allFiles')),
    [folders, t]
  )

  const answerConflicts = useCallback(
    async (run: DocumentCopyRunView): Promise<DocumentCopyRunView> => {
      const known = new Map(filesNow.current.map((file) => [file.id, file]))
      let current = run
      while (current.status === 'copied' && current.conflicts.length > 0) {
        const answer = askConflicts
          ? await askConflicts({
              operation: 'copy',
              folderName: folderLabel(current.folderId),
              rows: current.conflicts.map(({ documentId, conflict }) => {
                const file = known.get(documentId)
                const name = file ? documentDisplayName(file) : conflict.name
                return moveConflictRow({ id: documentId, name, path: documentPathIn(folders, file?.folderId, name) }, conflict)
              }),
            })
          : null
        const choices = current.conflicts.map(({ documentId }) => {
          const choice = answer?.get(documentId)
          return { documentId, choice: choice === 'replace' || choice === 'keep_both' ? (choice as CopyChoice) : ('skip' as const) }
        })
        current = await followCopyRun(await resolveDocumentCopyRun(current.id, choices))
      }
      return current
    },
    [askConflicts, folderLabel, folders]
  )

  const settle = useCallback(() => {
    working.current -= 1
    notifyDocumentsChanged()
    onSettled()
  }, [onSettled])

  const undo = useCallback(
    async (run: DocumentCopyRunView) => {
      working.current += 1
      const toastId = toast.loading(t('copyRun.removing', { count: removableCopies(run) }))
      try {
        const done = await followCopyRun(await undoDocumentCopyRun(run.id))
        if (done.removed.length > 0) toast.success(t('copyRun.removed', { count: done.removed.length }), { id: toastId })
        else toast.dismiss(toastId)
        if (done.removeFailed.length > 0) toast.error(t('copyRun.removeFailed', { count: done.removeFailed.length }))
      } catch {
        toast.error(t('copyRun.removeError'), { id: toastId })
      } finally {
        settle()
      }
    },
    [t, settle]
  )

  const copyItems = useCallback<CopyItems>(
    async (documentIds, folderId, folderName = folderLabel(folderId)) => {
      if (documentIds.length === 0) return 0
      working.current += 1
      const toastId = toast.loading(t('copyRun.copying', { count: documentIds.length }))
      try {
        const run = await answerConflicts(await followCopyRun(await startDocumentCopyRun(documentIds, folderId)))
        const count = run.copied.length
        if (count === 0) toast.dismiss(toastId)
        else {
          toast.success(t('copyRun.copied', { count, folder: folderName }), {
            id: toastId,
            ...(removableCopies(run) > 0 ? { action: undoAction(t('copyRun.undo'), () => undo(run)) } : {}),
          })
        }
        for (const message of copyRefusalCopy(run.refused, t)) toast.error(message)
        return count
      } catch {
        toast.error(t('copyRun.error'), { id: toastId })
        return 0
      } finally {
        settle()
      }
    },
    [folderLabel, t, answerConflicts, undo, settle]
  )

  return { copyItems, isWorking }
}

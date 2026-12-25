'use client'

import { undoToast } from '../lib/last-undo'
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { documentTitle, nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import {
  fetchDocumentMoveRun,
  resolveDocumentMoveRun,
  startDocumentMoveRun,
  undoDocumentMoveRun,
} from '@/lib/projects/document-move-runs/client'
import { isMoveRunWorking, type DocumentMoveRunView, type MoveChoice } from '@/lib/projects/document-move-runs/types'
import type { FileItem, FolderItem } from '../file-types'
import { documentPathIn } from '../lib/folder-path-label'
import { moveConflictRow } from '../lib/name-conflict'
import { itemOf, type SelectionKey } from '../lib/selection-key'
import { moveRefusalCopy } from '../lib/move-run-refusals'
import type { AskNameConflicts } from './use-name-conflict-prompt'

export const MOVE_RUN_POLL_MS = 1500
const READ_FAILURES_TOLERATED = 5

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function followMoveRun(run: DocumentMoveRunView, wait: (ms: number) => Promise<void> = pause): Promise<DocumentMoveRunView> {
  let current = run
  let failures = 0
  while (isMoveRunWorking(current)) {
    await wait(MOVE_RUN_POLL_MS)
    try {
      current = await fetchDocumentMoveRun(current.id)
      failures = 0
    } catch (error) {
      failures += 1
      if (failures > READ_FAILURES_TOLERATED) throw error
    }
  }
  return current
}

function isWithin(folders: readonly FolderItem[], target: string | null, folderId: string): boolean {
  for (let at = target; at !== null; at = folders.find((folder) => folder.id === at)?.parentId ?? null) {
    if (at === folderId) return true
  }
  return false
}

export type MoveItems = (keys: readonly SelectionKey[], folderId: string | null, folderName?: string) => Promise<number>

interface SelectionMoveRunOptions {
  files: readonly FileItem[]
  setFiles: Dispatch<SetStateAction<FileItem[]>>
  folders: readonly FolderItem[]
  moved: (fileId: string, folderId: string | null) => void
  askConflicts?: AskNameConflicts
  onSettled: () => void
}

export function useSelectionMoveRun({ files, setFiles, folders, moved, askConflicts, onSettled }: SelectionMoveRunOptions) {
  const t = useTranslations(filesCopy)
  const working = useRef(0)
  const isWorking = useCallback(() => working.current > 0, [])
  const filesNow = useRef(files)
  useEffect(() => {
    filesNow.current = files
  }, [files])

  const folderLabel = useCallback(
    (folderId: string | null) => (folderId ? (folders.find((folder) => folder.id === folderId)?.name ?? '') : t('folders.allFiles')),
    [folders, t]
  )

  const answerConflicts = useCallback(
    async (run: DocumentMoveRunView, known: ReadonlyMap<string, FileItem>): Promise<DocumentMoveRunView> => {
      let current = run
      while (current.status === 'moved' && current.conflicts.length > 0) {
        const answer = askConflicts
          ? await askConflicts({
              operation: 'move',
              folderName: folderLabel(current.folderId),
              rows: current.conflicts.map(({ documentId, conflict }) => {
                const file = known.get(documentId)
                const name = file ? documentTitle(file) : nameWithoutMarkdownEnding(conflict.name)
                return moveConflictRow({ id: documentId, name, path: documentPathIn(folders, file?.folderId, name) }, conflict)
              }),
            })
          : null
        const choices = current.conflicts.map(({ documentId }) => {
          const choice = answer?.get(documentId)
          return { documentId, choice: choice === 'replace' || choice === 'keep_both' ? (choice as MoveChoice) : ('skip' as const) }
        })
        current = await followMoveRun(await resolveDocumentMoveRun(current.id, choices))
      }
      return current
    },
    [askConflicts, folderLabel, folders]
  )

  const settleFiles = useCallback(
    (run: DocumentMoveRunView, previous: ReadonlyMap<string, string | null>) => {
      const done = new Map(run.moved.filter((item) => item.kind === 'document').map((item) => [item.id, item]))
      for (const [id, from] of previous) moved(id, done.has(id) ? run.folderId : from)
      setFiles((prev) =>
        prev.flatMap((file) => {
          const item = done.get(file.id)
          if (item?.replacedInto) return []
          return item?.filename ? [{ ...file, filename: item.filename, displayName: null }] : [file]
        })
      )
    },
    [moved, setFiles]
  )

  const settle = useCallback(() => {
    working.current -= 1
    notifyDocumentsChanged()
    onSettled()
  }, [onSettled])

  const undo = useCallback(
    async (run: DocumentMoveRunView) => {
      working.current += 1
      const toastId = toast.loading(t('selection.returning', { count: run.moved.length }))
      try {
        const done = await followMoveRun(await undoDocumentMoveRun(run.id))
        if (done.returned.length > 0) toast.success(t('selection.returned', { count: done.returned.length }), { id: toastId })
        else toast.dismiss(toastId)
        if (done.returnFailed.length > 0) toast.error(t('selection.returnFailed', { count: done.returnFailed.length }))
      } catch {
        toast.error(t('selection.returnError'), { id: toastId })
      } finally {
        settle()
      }
    },
    [t, settle]
  )

  const report = useCallback(
    (run: DocumentMoveRunView, toastId: string | number, folderName: string, mixed: boolean) => {
      const count = run.moved.length
      if (count === 0) toast.dismiss(toastId)
      else {
        toast.success(t(mixed ? 'selection.mixed.moved' : 'selection.moved', { count, folder: folderName }), {
          id: toastId,
          ...undoToast(t('folders.moveUndo'), () => undo(run)),
        })
      }
      for (const message of moveRefusalCopy(run.refused, mixed, t)) toast.error(message)
    },
    [t, undo]
  )

  const moveItems = useCallback<MoveItems>(
    async (keys, folderId, folderName = folderLabel(folderId)) => {
      const known = new Map(filesNow.current.map((file) => [file.id, file]))
      const items = keys.map(itemOf).filter((item) =>
        item.kind === 'folder'
          ? (folders.find((folder) => folder.id === item.id)?.parentId ?? null) !== folderId && !isWithin(folders, folderId, item.id)
          : (known.get(item.id)?.folderId ?? null) !== folderId
      )
      if (items.length === 0) return 0
      const mixed = items.some((item) => item.kind === 'folder')
      const previous = new Map<string, string | null>()
      for (const item of items) {
        if (item.kind !== 'document') continue
        previous.set(item.id, known.get(item.id)?.folderId ?? null)
        moved(item.id, folderId)
      }
      working.current += 1
      const toastId = toast.loading(t('selection.moving', { count: items.length }))
      try {
        const started = await followMoveRun(await startDocumentMoveRun(items, folderId))
        for (const { documentId } of started.conflicts) moved(documentId, previous.get(documentId) ?? null)
        const run = await answerConflicts(started, known)
        settleFiles(run, previous)
        report(run, toastId, folderName, mixed)
        return run.moved.length
      } catch {
        for (const [id, from] of previous) moved(id, from)
        toast.error(t('selection.moveError'), { id: toastId })
        return 0
      } finally {
        settle()
      }
    },
    [folderLabel, folders, moved, t, answerConflicts, settleFiles, report, settle]
  )

  return { moveItems, isWorking }
}

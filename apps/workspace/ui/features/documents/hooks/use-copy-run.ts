'use client'

import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { documentTitle, nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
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
import { fetchDocumentBinRun, restoreDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/client'
import { isBinRunWorking, type DocumentBinRunView } from '@/lib/projects/document-bin-runs/types'
import { followRun } from '@/lib/projects/follow-run'
import type { FileItem, FolderItem } from '../file-types'
import { undoToast } from '../lib/last-undo'
import { copyPlaceHref, type CopyPlace } from '../lib/copy-shelf'
import { documentPathIn } from '../lib/folder-path-label'
import { moveConflictRow } from '../lib/name-conflict'
import { documentIdsOf, folderIdsOf, type SelectionKey } from '../lib/selection-key'
import type { AskNameConflicts } from './use-name-conflict-prompt'

type Translate = ReturnType<typeof useTranslations>

const followCopyRun = (run: DocumentCopyRunView) => followRun(run, { isWorking: isCopyRunWorking, read: fetchDocumentCopyRun })

const followBinRun = (run: DocumentBinRunView) => followRun(run, { isWorking: isBinRunWorking, read: fetchDocumentBinRun })

export function copyRefusalCopy(refused: readonly CopyRefusal[], t: Translate): string[] {
  const count = (reason: CopyRefusal['reason']) => refused.filter((refusal) => refusal.reason === reason).length
  const ifc = count('ifc_restricted')
  const readOnly = count('forbidden')
  const gone = count('gone')
  const fileMissing = count('file_missing')
  const held = count('held')
  const licensed = count('licensed')
  const intoItself = count('into_itself')
  const unreadable = count('unreadable')
  const tooMany = count('too_many')
  const other = refused.length - ifc - readOnly - gone - fileMissing - held - licensed - intoItself - unreadable - tooMany
  const messages: string[] = []
  if (tooMany > 0) messages.push(t('copyRun.refusedTooMany'))
  if (intoItself > 0) messages.push(t('copyRun.refusedIntoItself', { count: intoItself }))
  if (unreadable > 0) messages.push(t('copyRun.refusedUnreadable', { count: unreadable }))
  if (ifc > 0) messages.push(t('folders.access.ifcRefused'))
  if (readOnly > 0) messages.push(t('copyRun.refusedReadOnly', { count: readOnly }))
  if (gone > 0) messages.push(t('copyRun.refusedGone', { count: gone }))
  if (fileMissing > 0) messages.push(t('copyRun.refusedFileMissing', { count: fileMissing }))
  if (held > 0) messages.push(t('copyRun.refusedHeld', { count: held }))
  if (licensed > 0) messages.push(t('copyRun.refusedLicensed', { count: licensed }))
  if (other > 0) messages.push(t('copyRun.refusedFailed', { count: other }))
  return messages
}

export type CopyItems = (
  keys: readonly SelectionKey[],
  folderId: string | null,
  folderName?: string,
  place?: CopyPlace
) => Promise<number>

/** Answers the documents that left this shelf. */
export type MoveToPlace = (documentIds: readonly string[], place: CopyPlace) => Promise<ReadonlySet<string>>

export function openCopyPlace(href: string): void {
  window.location.assign(href)
}

interface CopyRunOptions {
  files: readonly FileItem[]
  folders: readonly FolderItem[]
  askConflicts?: AskNameConflicts
  onSettled: () => void
}

export function useCopyRun({ files, folders, askConflicts, onSettled }: CopyRunOptions) {
  const t = useTranslations(filesCopy)
  const filesNow = useRef(files)
  filesNow.current = files

  const folderLabel = useCallback(
    (folderId: string | null) => (folderId ? (folders.find((folder) => folder.id === folderId)?.name ?? '') : t('folders.allFiles')),
    [folders, t]
  )

  const answerConflicts = useCallback(
    async (run: DocumentCopyRunView, targetName?: string): Promise<DocumentCopyRunView> => {
      const known = new Map(filesNow.current.map((file) => [file.id, file]))
      const folderNamed = new Map(folders.map((folder) => [folder.id, folder]))
      let current = run
      while (current.status === 'copied' && current.conflicts.length > 0) {
        const answer = askConflicts
          ? await askConflicts({
              operation: 'copy',
              folderName: targetName ?? folderLabel(current.folderId),
              rows: current.conflicts.map(({ documentId, conflict }) => {
                const file = known.get(documentId)
                const folder = folderNamed.get(documentId)
                const name = file ? documentTitle(file) : (folder?.name ?? nameWithoutMarkdownEnding(conflict.name))
                const at = file ? file.folderId : folder?.parentId
                return moveConflictRow({ id: documentId, name, path: documentPathIn(folders, at, name) }, conflict)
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
    notifyDocumentsChanged()
    onSettled()
  }, [onSettled])

  const undo = useCallback(
    async (run: DocumentCopyRunView) => {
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
    async (keys, folderId, folderName = folderLabel(folderId), place) => {
      const documentIds = documentIdsOf(keys)
      const folderIds = folderIdsOf(keys)
      if (keys.length === 0) return 0
      const toastId = toast.loading(t(folderIds.length > 0 ? 'copyRun.copyingMixed' : 'copyRun.copying', { count: keys.length }))
      try {
        const started = await startDocumentCopyRun({ documentIds, folderIds }, folderId, place?.target)
        const run = await answerConflicts(await followCopyRun(started), place ? folderName : undefined)
        const count = run.copied.length
        const withFolders = run.copied.some((item) => item.kind === 'folder')
        const undoing = removableCopies(run) > 0 ? { ...undoToast(t('copyRun.undo'), () => undo(run)) } : {}
        if (count === 0) toast.dismiss(toastId)
        else if (place) {
          const href = copyPlaceHref(place.target, folderId)
          toast.success(t(withFolders ? 'copyRun.copiedToMixed' : 'copyRun.copiedTo', { count, place: folderName }), {
            id: toastId,
            ...undoing,
            cancel: { label: t('copyRun.open'), onClick: () => openCopyPlace(href) },
          })
        } else {
          toast.success(t(withFolders ? 'copyRun.copiedMixed' : 'copyRun.copied', { count, folder: folderName }), { id: toastId, ...undoing })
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

  /** Takes the copies away only once every original is back, so that no file is ever in neither place. */
  const undoMove = useCallback(
    async (copies: DocumentCopyRunView, originals: DocumentBinRunView) => {
      const toastId = toast.loading(t('elsewhere.returning', { count: originals.binned.length }))
      try {
        const back = await followBinRun(await restoreDocumentBinRun(originals.id))
        if (back.restored.length < originals.binned.length) throw new Error('not every original came back')
        const removed = await followCopyRun(await undoDocumentCopyRun(copies.id))
        toast.success(t('elsewhere.returned', { count: back.restored.length }), { id: toastId })
        if (removed.removeFailed.length > 0) toast.error(t('copyRun.removeFailed', { count: removed.removeFailed.length }))
      } catch {
        toast.error(t('elsewhere.returnError'), { id: toastId })
      } finally {
        settle()
      }
    },
    [t, settle]
  )

  const moveToPlace = useCallback<MoveToPlace>(
    async (documentIds, place) => {
      const toastId = toast.loading(t('elsewhere.moving', { count: documentIds.length }))
      let copied = 0
      try {
        const started = await startDocumentCopyRun({ documentIds, folderIds: [] }, null, place.target)
        const copies = await answerConflicts(await followCopyRun(started), place.shelfName)
        copied = copies.copied.length
        for (const message of copyRefusalCopy(copies.refused, t)) toast.error(message)
        if (copied === 0) {
          toast.dismiss(toastId)
          return new Set()
        }
        const originals = await followBinRun(await startDocumentBinRun(copies.copied.map(({ id }) => id)))
        const moved = originals.binned.length
        if (moved === 0) toast.dismiss(toastId)
        else {
          toast.success(t('elsewhere.moved', { count: moved, project: place.shelfName }), {
            id: toastId,
            ...(moved === copied && removableCopies(copies) === copied ? undoToast(t('copyRun.undo'), () => undoMove(copies, originals)) : {}),
            cancel: { label: t('copyRun.open'), onClick: () => openCopyPlace(copyPlaceHref(place.target, null)) },
          })
        }
        if (moved < copied) toast.error(t('elsewhere.inBoth', { count: copied - moved, project: place.shelfName }))
        return new Set(originals.binned)
      } catch {
        toast.error(copied > 0 ? t('elsewhere.inBoth', { count: copied, project: place.shelfName }) : t('elsewhere.error'), { id: toastId })
        return new Set()
      } finally {
        settle()
      }
    },
    [t, answerConflicts, undoMove, settle]
  )

  return { copyItems, moveToPlace }
}

'use client'

import { changeDocuments } from '@/lib/documents/document-changes'
import { undoToast } from '../lib/last-undo'
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { documentTitle, nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { FileItem, FolderItem } from '../file-types'
import { refusalOf, throwUnlessOk, type ShelfRefusal } from '../lib/move-refusal'
import type { NameConflict } from '@/lib/documents/name-conflict-wire'
import {
  moveConflictRow,
  movePatchBody,
  nameConflictOfResponse,
  replaceUnavailableOfResponse,
  type SentConflictChoice,
} from '../lib/name-conflict'
import type { AskNameConflicts } from './use-name-conflict-prompt'
import { documentPathIn } from '../lib/folder-path-label'

const patchFolder = (documentId: string, folderId: string | null, onConflict?: SentConflictChoice, expectedFolderId?: string | null): Promise<Response> =>
  changeDocuments(`/api/documents/${documentId}/folder`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: movePatchBody(folderId, onConflict, expectedFolderId),
  })

const storedFilename = async (response: Response, conflict: NameConflict): Promise<string> => {
  const body: unknown = await response.json().catch(() => null)
  const filename = body && typeof body === 'object' ? (body as { filename?: unknown }).filename : undefined
  return typeof filename === 'string' && filename ? filename : conflict.suggestedName
}

interface HeldName {
  file: FileItem
  conflict: NameConflict
}

export function useDocumentMoves(
  files: readonly FileItem[],
  setFiles: Dispatch<SetStateAction<FileItem[]>>,
  folders: readonly FolderItem[],
  askConflicts?: AskNameConflicts
) {
  const t = useTranslations(filesCopy)
  const inFlight = useRef(0)
  const isMoving = useCallback(() => inFlight.current > 0, [])

  const seen = useRef(new Map<string, FileItem>())
  useEffect(() => {
    for (const file of files) seen.current.set(file.id, file)
  }, [files])

  const moved = useCallback(
    (fileId: string, folderId: string | null) =>
      setFiles((prev) => {
        if (prev.some((f) => f.id === fileId)) return prev.map((f) => (f.id === fileId ? { ...f, folderId } : f))
        const known = seen.current.get(fileId)
        return known ? [...prev, { ...known, folderId }] : prev
      }),
    [setFiles]
  )

  const folderLabel = useCallback(
    (folderId: string | null) =>
      folderId ? (folders.find((folder) => folder.id === folderId)?.name ?? '') : t('folders.allFiles'),
    [folders, t]
  )

  const refusalMessage = useCallback(
    (refusal: ShelfRefusal | null): string => {
      if (refusal === 'ifcRestricted') return t('folders.access.ifcRefused')
      if (refusal === 'readOnly') return t('folders.moveRefusedReadOnly')
      if (refusal === 'movedSince') return t('folders.moveUndoMovedSince')
      if (refusal === 'gone') return t('folders.moveRefusedGone')
      return t('actions.moveError')
    },
    [t]
  )

  const settleResolved = useCallback(
    (file: FileItem, folderId: string | null, choice: SentConflictChoice, filename: string) => {
      seen.current.delete(file.id)
      setFiles((prev) =>
        choice === 'replace'
          ? prev.filter((f) => f.id !== file.id)
          : prev.map((f) => (f.id === file.id ? { ...f, folderId, filename, displayName: null } : f))
      )
    },
    [setFiles]
  )

  const askAbout = useCallback(
    async (held: readonly HeldName[], folderId: string | null): Promise<Map<string, SentConflictChoice>> => {
      const chosen = new Map<string, SentConflictChoice>()
      if (!askConflicts || held.length === 0) return chosen
      const answer = await askConflicts({
        operation: 'move',
        folderName: folderLabel(folderId),
        rows: held.map(({ file, conflict }) => {
          const name = documentTitle(file)
          return moveConflictRow({ id: file.id, name, path: documentPathIn(folders, file.folderId, name) }, conflict)
        }),
      })
      for (const { file } of held) {
        const choice = answer?.get(file.id)
        if (choice && choice !== 'skip') chosen.set(file.id, choice)
      }
      return chosen
    },
    [askConflicts, folderLabel, folders]
  )

  const undo = useRef<(documentId: string, folderId: string | null, expectedFolderId: string | null) => Promise<void>>(async () => {})

  const dropInFolder = useCallback(
    async (documentId: string, folderId: string | null, { undoes }: { undoes?: { from: string | null } } = {}) => {
      const file = seen.current.get(documentId) ?? files.find((candidate) => candidate.id === documentId)
      if (!file || (file.folderId ?? null) === folderId) return
      const previousFolderId = file.folderId ?? null
      const name = documentTitle(file)

      moved(documentId, folderId)
      seen.current.set(documentId, { ...file, folderId })
      inFlight.current += 1
      try {
        const response = await patchFolder(documentId, folderId, undefined, undoes?.from)
        const conflict = askConflicts ? await nameConflictOfResponse(response) : null
        if (conflict) {
          moved(documentId, previousFolderId)
          seen.current.set(documentId, file)
          let asking = conflict
          let choice = (await askAbout([{ file, conflict: asking }], folderId)).get(documentId)
          let resolved = choice ? await patchFolder(documentId, folderId, choice, undoes?.from) : null
          for (let narrowed = resolved && (await replaceUnavailableOfResponse(resolved)); narrowed; ) {
            asking = { ...asking, choices: narrowed }
            choice = (await askAbout([{ file, conflict: asking }], folderId)).get(documentId)
            resolved = choice ? await patchFolder(documentId, folderId, choice, undoes?.from) : null
            narrowed = resolved && (await replaceUnavailableOfResponse(resolved))
          }
          if (!choice || !resolved) return
          await throwUnlessOk(resolved)
          const filename = await storedFilename(resolved, conflict)
          settleResolved(file, folderId, choice, filename)
          toast.success(
            choice === 'replace'
              ? t('nameConflicts.movedAsRevision', { name, existing: nameWithoutMarkdownEnding(conflict.existingName) })
              : t('actions.moved', { name: nameWithoutMarkdownEnding(filename), folder: folderLabel(folderId) })
          )
          return
        }
        await throwUnlessOk(response)
        if (undoes) {
          toast.success(t('folders.movedBack', { name, folder: folderLabel(folderId) }))
          return
        }
        toast.success(t('actions.moved', { name, folder: folderLabel(folderId) }), {
          ...undoToast(t('folders.moveUndo'), () => undo.current(documentId, previousFolderId, folderId)),
        })
      } catch (error) {
        moved(documentId, previousFolderId)
        seen.current.set(documentId, file)
        const refusal = refusalOf(error)
        if (refusal === 'movedSince') notifyDocumentsChanged()
        toast.error(refusalMessage(refusal))
      } finally {
        inFlight.current -= 1
      }
    },
    [files, moved, folderLabel, refusalMessage, askConflicts, askAbout, settleResolved, t]
  )
  undo.current = (documentId, folderId, from) => dropInFolder(documentId, folderId, { undoes: { from } })

  return { moved, dropInFolder, isMoving }
}

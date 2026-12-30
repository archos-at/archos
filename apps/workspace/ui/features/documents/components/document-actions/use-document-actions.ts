'use client'

import { moveRefusalText, shelfRefusalOf } from '../../lib/move-refusal'
import { documentPathIn, type PathFolder } from '../../lib/folder-path-label'
import { undoToast } from '../../lib/last-undo'
import { useCallback, useContext, useState } from 'react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { DOCUMENT_SCOPE_COPY, type DocumentScope } from './document-scope'
import { formatDate } from '@/lib/format'
import { startDocumentDownload } from '@/lib/documents/download'
import { printFile } from '@/lib/documents/print'
import { documentFileUrl } from '@/lib/documents/urls'
import { downloadFetched } from '@/lib/browser-download'
import { changeDocuments, notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { composeDocumentName, documentDisplayName, type NamedDocument, nameWithoutMarkdownEnding } from '@/lib/documents/display-name'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { documentBinResultSchema, type DocumentBinResult } from '@/lib/projects/document-bin-wire'
import { INGEST_RUNNING } from '@/lib/documents/reingest-codes'
import { documentsRestored } from '../../lib/restored-documents'
import { isPageFile } from '../../document-kind'
import { openPageNamed, typedTextSaved } from '../../pages/lib/open-pages'
import { requestReingest } from '../../lib/reingest-request'
import { requestCancelIngest } from '../../lib/cancel-request'
import type { NameConflict } from '@/lib/documents/name-conflict-wire'
import {
  moveConflictRow,
  movePatchBody,
  nameConflictOfResponse,
  replaceUnavailableOfResponse,
  type SentConflictChoice,
} from '../../lib/name-conflict'
import { NameConflictAskContext } from '../../hooks/use-name-conflict-prompt'


export interface ActionableDocument extends NamedDocument {
  id: string
  status?: string | null
  authoredBy?: string | null
  folderId?: string | null
  contentType?: string | null
  retryable?: boolean
}

export interface UseDocumentActionsOptions {
  document: ActionableDocument
  scope: DocumentScope
  onRenamed?: (documentId: string, displayName: string | null) => void
  onReingested?: (documentId: string, status: string) => void
  onCancelled?: (documentId: string, status: string) => void
  onDeleted?: (documentId: string) => void
  onMoved?: (documentId: string, folderId: string | null) => void
}

export type RenameOutcome = 'renamed' | 'failed' | 'nameTaken'

export interface DocumentActions {
  name: string
  isRenamed: boolean
  isRenaming: boolean
  isDeleting: boolean
  erases: boolean
  isDownloading: boolean
  isReingesting: boolean
  isCancelling: boolean
  downloadFailed: boolean
  rename: (displayName: string | null) => Promise<RenameOutcome>
  remove: () => Promise<boolean>
  download: () => Promise<void>
  downloadPdf: () => Promise<void>
  print: () => Promise<void>
  reingest: () => Promise<string | null>
  cancel: () => Promise<boolean>
  isMoving: boolean
  move: (folderId: string | null, folderName: string, folders?: readonly PathFolder[]) => Promise<boolean>
}

async function isLegalHoldRefusal(res: Response): Promise<boolean> {
  const body: unknown = await res.json().catch(() => null)
  if (!body || typeof body !== 'object') return false
  const details = (body as { details?: unknown }).details
  return (
    !!details &&
    typeof details === 'object' &&
    (details as { reason?: unknown }).reason === LEGAL_HOLD_REASON
  )
}

const HELD_STATUS = 'quarantined'

function removal(erases: boolean, documentId: string): [string, RequestInit] {
  const document = `/api/documents/${encodeURIComponent(documentId)}`
  return erases ? [document, { method: 'DELETE' }] : [`${document}/bin`, { method: 'POST' }]
}

const pageRenditionUrl = (documentId: string): string => `/api/documents/${encodeURIComponent(documentId)}/page/rendition`

/** A page leaves the workspace as its reader sees it; how it is stored is nobody's file format. */
async function downloadPage(documentId: string, name: string): Promise<boolean> {
  await typedTextSaved(documentId).catch(() => undefined)
  return (await downloadFetched(pageRenditionUrl(documentId), `${name}.pdf`)).saved
}

async function binnedAs(res: Response): Promise<DocumentBinResult | null> {
  const parsed = documentBinResultSchema.safeParse(await res.json().catch(() => null))
  return parsed.success ? parsed.data : null
}

export function useDocumentActions({
  document,
  scope,
  onRenamed,
  onDeleted,
  onReingested,
  onCancelled,
  onMoved,
}: UseDocumentActionsOptions): DocumentActions {
  const t = useTranslations(DOCUMENT_SCOPE_COPY[scope])
  const tFiles = useTranslations(filesCopy)
  const tPages = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const askConflicts = useContext(NameConflictAskContext)
  const [isRenaming, setIsRenaming] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isReingesting, setIsReingesting] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [isMoving, setIsMoving] = useState(false)
  const [downloadFailed, setDownloadFailed] = useState(false)

  const storedName = documentDisplayName(document)
  const name = nameWithoutMarkdownEnding(storedName)
  const ownName = documentDisplayName({ ...document, displayName: null })
  const isRenamed = storedName !== ownName
  const erases = document.status === HELD_STATUS
  const isPage = isPageFile(document)

  const renameFailed = isPage ? tPages('rename.failed') : t('rename.error')
  const deleteFailed = isPage ? tPages('own.deleteFailed', { title: name }) : t('delete.error')
  const deleteHeld = isPage ? tPages('own.deleteHeld', { title: name }) : t('delete.legalHold')
  const moveFailed = isPage ? tPages('own.moveFailed', { title: name }) : t('actions.moveError')

  const rename = useCallback(
    async (displayName: string | null): Promise<RenameOutcome> => {
      setIsRenaming(true)
      try {
        const res = await changeDocuments(`/api/documents/${document.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName }),
        })
        if (await nameConflictOfResponse(res)) return 'nameTaken'
        if (!res.ok) throw new Error(`Rename failed (${res.status})`)
        const body: unknown = await res.json().catch(() => null)
        const stored =
          body !== null && typeof body === 'object' && 'displayName' in body
            ? ((body as { displayName: string | null }).displayName ?? null)
            : displayName
        onRenamed?.(document.id, stored)
        openPageNamed(document.id, nameWithoutMarkdownEnding(stored ?? document.filename))
        const before = document.displayName ?? null
        const undo = async (): Promise<void> => {
          const back = await changeDocuments(`/api/documents/${document.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: before }),
          }).catch(() => null)
          if (!back?.ok) {
            toast.error(renameFailed)
            return
          }
          onRenamed?.(document.id, before)
          openPageNamed(document.id, nameWithoutMarkdownEnding(before ?? document.filename))
          toast.success(tFiles('workspace.renameUndone', { name: nameWithoutMarkdownEnding(before ?? ownName) }))
        }
        const said = stored === null ? t('rename.restored', { name: ownName }) : t('rename.success', { name: nameWithoutMarkdownEnding(stored) })
        if (before === stored) toast.success(said)
        else toast.success(said, { ...undoToast(tFiles('folders.moveUndo'), undo) })
        return 'renamed'
      } catch {
        toast.error(renameFailed)
        return 'failed'
      } finally {
        setIsRenaming(false)
      }
    },
    [document.id, ownName, document.displayName, onRenamed, renameFailed, t, tFiles]
  )

  const remove = useCallback(async (): Promise<boolean> => {
    setIsDeleting(true)
    try {
      const res = await changeDocuments(...removal(erases, document.id))
      if (res.status === 409 && (await isLegalHoldRefusal(res))) {
        toast.error(deleteHeld)
        return false
      }
      if (!res.ok && res.status !== 204) throw new Error(`Delete failed (${res.status})`)
      const binned = erases ? null : await binnedAs(res)
      const restore = async (): Promise<void> => {
        try {
          const restored = await changeDocuments(`/api/documents/${encodeURIComponent(document.id)}/restore`, { method: 'POST' })
          if (!restored.ok) throw new Error(`Restore failed (${restored.status})`)
          documentsRestored()
          toast.success(tFiles('workspace.restoreUndone', { name }))
        } catch {
          toast.error(tFiles('workspace.restoreUndoFailed', { name }))
        }
      }
      if (binned) {
        const date = formatDate(binned.purgeAfter, locale)
        const said = binned.subpages > 0 ? tPages('own.binnedWithSubpages', { title: name, count: binned.subpages, date }) : tFiles('workspace.binFolderDone', { name, date })
        const [stayed] = binned.stayed
        toast.success(said, {
          ...(stayed ? { description: tPages('own.subpagesStayed', { count: binned.stayed.length, title: stayed.title }) } : {}),
          ...undoToast(tFiles('folders.moveUndo'), restore),
        })
      } else toast.success(t('delete.success', { name }))
      onDeleted?.(document.id)
      return true
    } catch {
      toast.error(erases ? tFiles('erase.error') : deleteFailed)
      return false
    } finally {
      setIsDeleting(false)
    }
  }, [document.id, name, onDeleted, erases, deleteFailed, deleteHeld, t, tFiles, tPages, locale])

  const download = useCallback(async (): Promise<void> => {
    setDownloadFailed(false)
    setIsDownloading(true)
    try {
      const downloaded = isPage ? downloadPage(document.id, name) : startDocumentDownload(document.id, composeDocumentName(name, document.filename))
      if (!(await downloaded)) setDownloadFailed(true)
    } finally {
      setIsDownloading(false)
    }
  }, [document.id, document.filename, name, isPage])

  const downloadPdf = useCallback(async (): Promise<void> => {
    setDownloadFailed(false)
    setIsDownloading(true)
    try {
      if (!(await startDocumentDownload(document.id, name, { format: 'pdf' }))) setDownloadFailed(true)
    } finally {
      setIsDownloading(false)
    }
  }, [document.id, name])

  const print = useCallback(async (): Promise<void> => {
    const preparing = toast.loading(tFiles('print.preparing', { name }))
    if (isPage) await typedTextSaved(document.id).catch(() => undefined)
    const opened = await printFile(isPage ? pageRenditionUrl(document.id) : documentFileUrl(document.id))
    toast.dismiss(preparing)
    if (!opened) toast.error(tFiles('print.failed', { name }))
  }, [document.id, name, isPage, tFiles])

  const reingest = useCallback(async (): Promise<string | null> => {
    setIsReingesting(true)
    try {
      const outcome = await requestReingest(document.id)
      if (outcome.kind === 'failed') {
        toast.error(t('actions.reingestError'))
        return null
      }
      if (outcome.kind === 'unchanged') {
        toast.info(t('actions.reingestWouldFailAgain'))
        return null
      }
      if (outcome.kind === 'settled') {
        toast.info(t(outcome.code === INGEST_RUNNING ? 'actions.reingestRunning' : 'actions.reingestAlreadyDone'))
      }
      notifyDocumentsChanged()
      if (outcome.status) onReingested?.(document.id, outcome.status)
      return outcome.status
    } finally {
      setIsReingesting(false)
    }
  }, [document.id, onReingested, t])

  const cancel = useCallback(async (): Promise<boolean> => {
    setIsCancelling(true)
    try {
      const outcome = await requestCancelIngest(document.id)
      if (outcome.kind === 'failed') {
        toast.error(t('actions.cancelError'))
        return false
      }
      if (outcome.kind === 'finished') {
        toast.info(t('actions.cancelFinished'))
        return false
      }
      if (outcome.kind === 'unavailable') {
        toast.info(t('actions.cancelUnavailable'))
        return false
      }
      toast.success(t('actions.cancelled', { name }))
      onCancelled?.(document.id, 'cancelled')
      return true
    } finally {
      setIsCancelling(false)
    }
  }, [document.id, name, onCancelled, t])

  const move = useCallback(
    async (folderId: string | null, folderName: string, folders: readonly PathFolder[] = []): Promise<boolean> => {
      setIsMoving(true)
      const send = (onConflict?: SentConflictChoice) =>
        changeDocuments(`/api/documents/${document.id}/folder`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: movePatchBody(folderId, onConflict),
        })
      try {
        let res = await send()
        const conflict = await nameConflictOfResponse(res)
        let movedAs = name
        if (conflict) {
          const path = documentPathIn(folders, document.folderId, name)
          const askAbout = async (asking: NameConflict) =>
            askConflicts
              ? (await askConflicts({ operation: 'move', folderName, rows: [moveConflictRow({ id: document.id, name, path }, asking)] }))?.get(
                  document.id
                )
              : undefined
          let choice = await askAbout(conflict)
          if (!choice || choice === 'skip') {
            if (!askConflicts) toast.error(tFiles('errors.nameConflict', { name }))
            return false
          }
          for (let offered = await replaceUnavailableOfResponse((res = await send(choice))); offered; ) {
            choice = await askAbout({ ...conflict, choices: offered })
            if (!choice || choice === 'skip') return false
            offered = await replaceUnavailableOfResponse((res = await send(choice)))
          }
          if (res.ok && choice === 'replace') {
            onDeleted?.(document.id)
            toast.success(tFiles('nameConflicts.movedAsRevision', { name, existing: nameWithoutMarkdownEnding(conflict.existingName) }))
            return true
          }
          movedAs = nameWithoutMarkdownEnding(conflict.suggestedName)
        }
        if (!res.ok) {
          toast.error(moveRefusalText(await shelfRefusalOf(res), tFiles, { name, folder: folderName }) ?? moveFailed)
          return false
        }
        onMoved?.(document.id, folderId)
        const from = document.folderId ?? null
        const moveBack = async (): Promise<void> => {
          const back = await changeDocuments(`/api/documents/${document.id}/folder`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: movePatchBody(from, undefined, folderId),
          }).catch(() => null)
          if (back && !back.ok && (await shelfRefusalOf(back)) === 'movedSince') {
            notifyDocumentsChanged()
            toast.error(tFiles('folders.moveUndoMovedSince'))
            return
          }
          if (!back?.ok) {
            toast.error(moveFailed)
            return
          }
          onMoved?.(document.id, from)
          toast.success(tFiles('folders.movedBackHere', { name: movedAs }))
        }
        toast.success(t('actions.moved', { name: movedAs, folder: folderName }), {
          ...undoToast(tFiles('folders.moveUndo'), moveBack),
        })
        return true
      } catch {
        toast.error(moveFailed)
        return false
      } finally {
        setIsMoving(false)
      }
    },
    [document.id, document.folderId, name, onMoved, onDeleted, askConflicts, moveFailed, t, tFiles]
  )

  return {
    name,
    isRenamed,
    isRenaming,
    isDeleting,
    erases,
    isDownloading,
    isReingesting,
    isCancelling,
    isMoving,
    downloadFailed,
    rename,
    remove,
    download,
    downloadPdf,
    print,
    reingest,
    cancel,
    move,
  }
}

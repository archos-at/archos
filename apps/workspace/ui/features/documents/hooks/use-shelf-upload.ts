'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FolderItem } from '../file-types'
import { takeDroppedFiles } from '../lib/dropped-file-handover'
import { ensureFolders as ensureFolderPaths } from '../lib/ensure-folders'
import { droppedPath, filesToUpload, samePlanOutcome, type FolderUploadPlan } from '../lib/folder-upload-plan'
import type { NameConflict } from '@/lib/documents/name-conflict-wire'
import { uploadConflictRow, type SentConflictChoice } from '../lib/name-conflict'
import { isZipArchive } from '../lib/zip-types'
import { splitMailArchives } from '../lib/mail-archive'
import type { FileShelf, ShelfEndpoints, ShelfUploadApi } from '../lib/file-shelf'
import { useUploadDecision, type SettledPlan } from './use-upload-decision'
import { useNameConflictPrompt } from './use-name-conflict-prompt'
import type { UploadFilesOptions } from './file-upload-types'
import type { DropInfo } from './use-file-drag-drop'
import { sealHeldUploadBatch, type HeldUploadBatch } from '../lib/upload-batch'
import { UploadScreeningPolicyUnavailableError } from '@/adapters/api/upload-screening-policy'

export interface ShelfUploadOptions {
  shelf: Pick<FileShelf, 'probeNames' | 'probeRevisions' | 'handoverKey' | 'takeMailArchives'> & {
    endpoints: Pick<ShelfEndpoints, 'folders'>
    projectId?: string | null
  }
  upload: Pick<ShelfUploadApi, 'uploadFiles' | 'refusalOf'>
  folders: readonly FolderItem[]
  foldersReady: boolean
  foldersSettled?: boolean
  selectedFolderId: string | null
  loadFolders: () => Promise<unknown>
  loadFiles: (quiet?: boolean) => Promise<unknown>
  uploading?: boolean
  takePageExport?: (files: File[], folderId: string | null) => Promise<File[]>
  importingPages?: boolean
  folderReviewed?: boolean
}

export interface UploadTarget {
  folderId?: string | null
  info?: DropInfo
  asFiles?: boolean
}

interface QueuedDrop {
  files: File[]
  folderId: string | null
  asFiles: boolean
  mailsReleased: boolean
}

export function useShelfUpload({
  shelf,
  upload,
  folders,
  foldersReady,
  foldersSettled = foldersReady,
  selectedFolderId,
  loadFolders,
  loadFiles,
  uploading = false,
  takePageExport,
  importingPages = false,
  folderReviewed = false,
}: ShelfUploadOptions) {
  const t = useTranslations(filesCopy)
  const decision = useUploadDecision({ projectId: shelf.projectId ?? null, folderReviewed })
  const { propose, setReleased, settle, changeRevision, changeConflict, plan, setOpen, setPending } = decision
  const { uploadFiles, refusalOf } = upload
  const conflictPrompt = useNameConflictPrompt()
  const { ask } = conflictPrompt
  const { probeNames, probeRevisions, handoverKey, takeMailArchives } = shelf
  const { folders: foldersEndpoint } = shelf.endpoints

  const pathOf = useCallback(
    (folderId: string | null) => (folderId ? (folders.find((folder) => folder.id === folderId)?.path ?? null) : null),
    [folders]
  )

  const base = useRef<{ folderId: string | null; path: string | null; mailsReleased: boolean }>({ folderId: null, path: null, mailsReleased: false })
  const [plannedFolderId, setPlannedFolderId] = useState<string | null>(null)
  const plannedFolderName = folders.find((folder) => folder.id === plannedFolderId)?.name ?? null

  const send = useCallback(
    (files: File[], options: UploadFilesOptions): Promise<number> => {
      const go = (batch: File[], sent: UploadFilesOptions): Promise<number> =>
        uploadFiles(batch, { ...sent, onNameConflicts: (conflicts, held, asked) => void answer(conflicts, asked, held) })
      async function answer(
        conflicts: ReadonlyArray<{ file: File; conflict: NameConflict }>,
        sent: UploadFilesOptions,
        held: HeldUploadBatch | null
      ) {
        const choices = await ask({
          operation: 'upload',
          folderName: '',
          rows: conflicts.map(({ file, conflict }, index) =>
            uploadConflictRow({ key: String(index), path: droppedPath(file), name: file.name }, conflict)
          ),
        })
        const chosen = new Map<File, SentConflictChoice>()
        conflicts.forEach(({ file }, index) => {
          const choice = choices?.get(String(index))
          if (choice && choice !== 'skip') chosen.set(file, choice)
        })
        const skipped = conflicts.length - chosen.size
        if (chosen.size === 0) {
          if (held) await sealHeldUploadBatch(held, skipped)
          return
        }
        await go([...chosen.keys()], {
          ...sent,
          excludedByScreening: [],
          onConflict: (file) => chosen.get(file) ?? null,
          ...(held ? { continueBatch: { ...held, unchanged: held.unchanged + skipped } } : {}),
        })
        await loadFiles(true)
      }
      return go(files, options)
    },
    [ask, uploadFiles, loadFiles]
  )

  const unpackArchives = useCallback(
    async (incoming: File[]): Promise<File[]> => {
      if (!incoming.some(isZipArchive)) return incoming
      const reading = toast.loading(t('zip.reading'))
      try {
        const { expandZips } = await import('../lib/expand-zip')
        const { files, notes } = await expandZips(incoming)
        for (const note of notes) toast.error(t(`zip.${note.reason}`, { name: note.zip, limit: note.limit }))
        return files
      } finally {
        toast.dismiss(reading)
      }
    },
    [t]
  )

  const applyPlan = useRef<(plan: FolderUploadPlan) => Promise<void>>(async () => undefined)

  const proposeDrop = useCallback(
    (drop: QueuedDrop): Promise<void> => {
      const target = { folderId: drop.folderId, path: pathOf(drop.folderId), mailsReleased: drop.mailsReleased }
      base.current = target
      setPlannedFolderId(target.folderId)
      const asFiles = drop.asFiles || !takePageExport ? Promise.resolve(drop.files) : takePageExport(drop.files, drop.folderId)
      return asFiles
        .then(unpackArchives)
        .then((files) => {
          if (files.length === 0) return null
          return propose(
            {
              files,
              documents: probeNames,
              revisionOffers: probeRevisions,
              folders,
              currentFolderId: target.folderId,
              screeningBasePath: target.path,
              refusalOf,
            },
            (direct) => void send(direct, { folderIdFor: () => target.folderId, folderPathFor: () => target.path, mailReleased: () => target.mailsReleased })
          )
        })
        .then((settled) => {
          if (settled) void applyPlan.current(settled)
        })
        .catch((error: unknown) => {
          toast.error(
            error instanceof UploadScreeningPolicyUnavailableError
              ? t('errors.screeningPolicyUnavailable')
              : t('folderUpload.compareError')
          )
        })
    },
    [takePageExport, unpackArchives, propose, probeNames, probeRevisions, send, folders, pathOf, refusalOf, t]
  )

  const queue = useRef<QueuedDrop[]>([])
  const [queued, setQueued] = useState(0)
  const [proposing, setProposing] = useState(false)
  const busy = proposing || importingPages || decision.open || decision.pending || uploading || !foldersSettled

  const handleUpload = useCallback(
    (incoming: File[], target: UploadTarget = {}) => {
      const { info } = target
      if (info?.truncated) toast.warning(t('workspace.dropTruncated', { count: incoming.length }))
      if (info && info.unreadable > 0) toast.warning(t('workspace.dropUnreadable', { count: info.unreadable }))
      const { archives, rest } = splitMailArchives(incoming, takeMailArchives ? undefined : refusalOf)
      if (archives.length > 0) {
        if (takeMailArchives) takeMailArchives(archives)
        else toast.error(t('workspace.mailArchiveNotHere', { count: archives.length, names: archives.map((file) => file.name).join(', ') }))
      }
      if (rest.length === 0) return
      const drop: QueuedDrop = { files: rest, folderId: target.folderId === undefined ? selectedFolderId : target.folderId, asFiles: target.asFiles === true, mailsReleased: info?.mailsReleased === true }
      if (busy || queue.current.length > 0) {
        queue.current.push(drop)
        setQueued(queue.current.length)
        if (foldersSettled && !drop.asFiles) toast.info(t('workspace.dropQueued'))
        return
      }
      setProposing(true)
      void proposeDrop(drop).finally(() => setProposing(false))
    },
    [busy, foldersSettled, selectedFolderId, proposeDrop, takeMailArchives, refusalOf, t]
  )

  useEffect(() => {
    if (busy || queued === 0) return
    const next = queue.current.shift()
    setQueued(queue.current.length)
    if (!next) return
    setProposing(true)
    void proposeDrop(next).finally(() => setProposing(false))
  }, [busy, queued, proposeDrop])

  const onReleaseChange = useCallback(
    (file: File, released: boolean) => {
      setReleased(file, released).catch(() => toast.error(t('folderUpload.compareError')))
    },
    [setReleased, t]
  )

  useEffect(() => {
    if (!handoverKey || !foldersReady) return
    const handedOver = takeDroppedFiles(handoverKey)
    if (handedOver.length > 0) handleUpload(handedOver)
  }, [handoverKey, handleUpload, foldersReady])

  const ensureFolders = useCallback(
    async (paths: string[]): Promise<Record<string, string> | null> => {
      try {
        return await ensureFolderPaths(foldersEndpoint, base.current.folderId, paths)
      } catch {
        setPending(false)
        toast.error(t('folderUpload.foldersError'))
        return null
      }
    },
    [foldersEndpoint, setPending, t]
  )

  const settlePlan = useCallback(
    async (shown: FolderUploadPlan): Promise<SettledPlan | null> => {
      try {
        const settled = await settle()
        if (!settled) return null
        if (samePlanOutcome(shown, settled.plan)) return settled
        toast.error(t('folderUpload.planChanged'))
      } catch (error) {
        toast.error(
          error instanceof UploadScreeningPolicyUnavailableError
            ? t('errors.screeningPolicyUnavailable')
            : t('folderUpload.compareError')
        )
      }
      return null
    },
    [settle, t]
  )

  const uploadPlan = useCallback(async (shown: FolderUploadPlan) => {
    if (filesToUpload(shown).length === 0) return
    setPending(true)

    const settled = await settlePlan(shown)
    if (!settled) {
      setPending(false)
      return
    }
    const { policy } = settled
    const selected = filesToUpload(settled.plan)

    const byPath = await ensureFolders(settled.plan.folders.map((folder) => folder.path))
    if (byPath === null) return

    try {
      const { folderId: baseFolderId, path: basePath, mailsReleased } = base.current
      const folderIdByFile = new Map<File, string | null>()
      for (const planned of selected) {
        folderIdByFile.set(planned.file, planned.targetPath ? (byPath[planned.targetPath] ?? baseFolderId) : baseFolderId)
      }
      const plannedByFile = new Map(selected.map((planned) => [planned.file, planned]))
      setOpen(false)
      const uploaded = await send(
        selected.map((planned) => planned.file),
        {
          folderIdFor: (file) => folderIdByFile.get(file) ?? null,
          folderPathFor: (file) => {
            const target = plannedByFile.get(file)?.targetPath ?? ''
            return [basePath, target].filter(Boolean).join('/') || null
          },
          screeningReleased: (file) => plannedByFile.get(file)?.screeningReleased === true,
          mailReleased: () => mailsReleased,
          revisionOf: (file) => {
            const offer = plannedByFile.get(file)?.revisionOf
            return offer?.chosen ? offer.of.id : null
          },
          onConflict: (file) => plannedByFile.get(file)?.onConflict ?? null,
          screeningPolicy: policy,
          excludedByScreening: settled.plan.files
            .filter((planned) => planned.action === 'excluded')
            .map((planned) => planned.screening ?? []),
        }
      )
      await loadFolders()
      await loadFiles(true)
      if (uploaded === 0) return
      toast.success(
        t('folderUpload.done', { uploaded: String(uploaded), skipped: String(settled.plan.counts.unchanged) })
      )
    } catch {
      toast.error(t('folderUpload.applyError'))
    } finally {
      setPending(false)
    }
  }, [send, loadFolders, loadFiles, ensureFolders, settlePlan, t, setOpen, setPending])
  useEffect(() => {
    applyPlan.current = uploadPlan
  }, [uploadPlan])
  const applyFolderPlan = useCallback(async () => {
    if (plan) await uploadPlan(plan)
  }, [plan, uploadPlan])

  return {
    handleUpload,
    applyFolderPlan,
    onReleaseChange,
    onRevisionChange: changeRevision,
    onConflictChange: changeConflict,
    conflictPrompt,
    decision,
    plannedFolderName,
  }
}

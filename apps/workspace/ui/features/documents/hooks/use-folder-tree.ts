'use client'

import { changeDocuments } from '@/lib/documents/document-changes'
import { undoToast } from '../lib/last-undo'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isProjectClosedBody } from '@/lib/projects/project-status'
import { formatDate } from '@/lib/format'
import type { FolderItem } from '../file-types'
import type { FolderAccessLevel } from '../lib/file-shelf'
import { refusalOf, shelfRefusalOf, throwUnlessOk } from '../lib/move-refusal'

export interface FolderTreeOptions {
  foldersUrl: string
  initialFolders?: readonly FolderItem[]
  initialRootAccess?: FolderAccessLevel
  selectedFolderId: string | null
  onSelectFolder: (id: string | null, how?: { replace?: boolean }) => void
  reloadFiles: (quiet?: boolean) => Promise<unknown>
  binHref?: string
}

export interface FolderDeleteConfirm {
  question: string
  toBin: boolean
  confirm: () => Promise<void>
  cancel: () => void
}

const holds = (folders: readonly FolderItem[], folderId: string, within: string | null): boolean => {
  const parents = new Map(folders.map((folder) => [folder.id, folder.parentId]))
  for (let at = within, steps = 0; at && steps <= folders.length; steps += 1) {
    if (at === folderId) return true
    at = parents.get(at) ?? null
  }
  return false
}

export function useFolderTree({
  foldersUrl,
  initialFolders,
  initialRootAccess = 'write',
  selectedFolderId,
  onSelectFolder,
  reloadFiles,
  binHref,
}: FolderTreeOptions) {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const router = useRouter()
  const [folders, setFolders] = useState<FolderItem[]>(() => [...(initialFolders ?? [])])
  const [isLoading, setIsLoading] = useState(initialFolders === undefined)
  const [hasAnswer, setHasAnswer] = useState(initialFolders !== undefined)
  const [error, setError] = useState(false)
  const [rootAccess, setRootAccess] = useState<FolderAccessLevel>(initialRootAccess)
  const [deleteConfirm, setDeleteConfirm] = useState<FolderDeleteConfirm | null>(null)

  const generation = useRef(0)
  const answered = useRef(initialFolders !== undefined)
  const load = useCallback(() => {
    const stamp = ++generation.current
    setIsLoading(true)
    setError(false)
    return fetch(foldersUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load folders (${response.status})`)
        return response.json()
      })
      .then((data: { folders?: FolderItem[]; rootAccess?: FolderAccessLevel }) => {
        if (stamp !== generation.current) return
        setFolders(data.folders ?? [])
        setRootAccess(data.rootAccess === 'read' ? 'read' : 'write')
        answered.current = true
      })
      .catch(() => {
        if (stamp !== generation.current || answered.current) return
        setFolders([])
        setError(true)
      })
      .finally(() => {
        if (stamp !== generation.current) return
        setIsLoading(false)
        setHasAnswer(true)
      })
  }, [foldersUrl])

  const seeded = useRef(initialFolders !== undefined)
  useEffect(() => {
    if (seeded.current) {
      seeded.current = false
      return
    }
    void load()
  }, [load])

  const parentName = useCallback(
    (parentId: string | null) =>
      parentId ? (folders.find((f) => f.id === parentId)?.name ?? '') : t('folders.allFiles'),
    [folders, t]
  )

  const createFolder = useCallback(
    async (name: string, parentId?: string): Promise<FolderItem | null> => {
      const response = await fetch(foldersUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, parentId }),
      }).catch(() => null)
      if (!response?.ok) {
        toast.error(
          response && (await shelfRefusalOf(response)) === 'nameTaken'
            ? t('folders.nameTaken', { name, parent: parentName(parentId ?? null) })
            : t('workspace.createFolderError')
        )
        return null
      }
      const data: { folder: FolderItem } = await response.json()
      setFolders((prev) => [...prev, data.folder])
      return data.folder
    },
    [foldersUrl, parentName, t]
  )
  const create = useCallback(
    async (name: string, parentId?: string) => (await createFolder(name, parentId)) !== null,
    [createFolder]
  )

  const renameNow = useRef<(folderId: string, name: string, options?: { undoable?: boolean }) => Promise<boolean>>(
    async () => false
  )
  const rename = useCallback(
    async (folderId: string, name: string, { undoable = true }: { undoable?: boolean } = {}) => {
      const response = await fetch(`${foldersUrl}/${folderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      }).catch(() => null)
      if (!response?.ok) {
        const parentId = folders.find((folder) => folder.id === folderId)?.parentId ?? null
        toast.error(
          response && (await shelfRefusalOf(response)) === 'nameTaken'
            ? t('folders.nameTaken', { name, parent: parentName(parentId) })
            : t('workspace.renameFolderError')
        )
        return false
      }
      const data = await response.json()
      await load()
      setFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, ...data.folder } : f)))
      const before = folders.find((folder) => folder.id === folderId)?.name
      if (undoable && before && before !== name) {
        toast.success(t('folders.renamed', { name }), {
          ...undoToast(t('folders.moveUndo'), () => renameNow.current(folderId, before, { undoable: false })),
        })
      }
      return true
    },
    [foldersUrl, folders, parentName, t, load]
  )

  renameNow.current = rename

  const describe = useCallback(
    async (folderId: string, description: string | null) => {
      const response = await fetch(`${foldersUrl}/${folderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description }),
      }).catch(() => null)
      if (!response?.ok) {
        toast.error(t('folders.description.saveError'))
        return false
      }
      const data = (await response.json()) as { folder?: Partial<FolderItem> }
      setFolders((prev) =>
        prev.map((f) => (f.id === folderId ? { ...f, description: data.folder?.description ?? description } : f))
      )
      return true
    },
    [foldersUrl, t]
  )

  const inFlight = useRef(0)
  const isMoving = useCallback(() => inFlight.current > 0, [])
  const undo = useRef<(folderId: string, parentId: string | null) => Promise<void>>(async () => {})

  const move = useCallback(
    async (draggedFolderId: string, parentId: string | null, { undoable = true }: { undoable?: boolean } = {}) => {
      const folder = folders.find((candidate) => candidate.id === draggedFolderId)
      if (!folder || (folder.parentId ?? null) === parentId) return
      const previousParentId = folder.parentId ?? null
      const setParent = (next: string | null) =>
        setFolders((prev) => prev.map((f) => (f.id === draggedFolderId ? { ...f, parentId: next } : f)))

      setParent(parentId)
      inFlight.current += 1
      try {
        await throwUnlessOk(
          await fetch(`${foldersUrl}/${draggedFolderId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ parentId }),
          })
        )
        await load()
        const done = { name: folder.name, parent: parentName(parentId) }
        if (!undoable) {
          toast.success(t('folders.movedBack', { name: folder.name, folder: parentName(parentId) }))
          return
        }
        toast.success(t('folders.movedFolder', done), {
          ...undoToast(t('folders.moveUndo'), () => undo.current(draggedFolderId, previousParentId)),
        })
      } catch (error) {
        setParent(previousParentId)
        const refusal = refusalOf(error)
        toast.error(
          refusal === 'nameTaken'
            ? t('folders.nameTaken', { name: folder.name, parent: parentName(parentId) })
            : refusal === 'ifcRestricted'
              ? t('folders.access.ifcRefused')
              : refusal === 'readOnly'
                ? t('folders.moveRefusedReadOnly')
                : refusal === 'gone'
                  ? t('folders.moveRefusedGone')
                  : t('folders.moveFolderError')
        )
        if (refusal === 'gone' || refusal === 'nameTaken') void load()
      } finally {
        inFlight.current -= 1
      }
    },
    [folders, foldersUrl, load, parentName, t]
  )
  undo.current = (folderId, parentId) => move(folderId, parentId, { undoable: false })

  const restoreBinned = useCallback(
    async (folder: FolderItem): Promise<void> => {
      try {
        const binPath = foldersUrl.replace(/\/folders$/, '/bin')
        const restored = await changeDocuments(`${binPath}/${encodeURIComponent(folder.id)}/restore`, { method: 'POST' })
        if (!restored.ok) throw new Error(`Restore failed (${restored.status})`)
        await Promise.all([load(), reloadFiles(true)])
        toast.success(t('workspace.restoreUndone', { name: folder.name }))
      } catch {
        toast.error(t('workspace.restoreUndoFailed', { name: folder.name }))
      }
    },
    [foldersUrl, load, reloadFiles, t]
  )

  const leaving = useRef<string | null>(null)

  const deleteNow = useCallback(
    async (folder: FolderItem, parent: string): Promise<boolean> => {
      const response = await changeDocuments(`${foldersUrl}/${folder.id}`, { method: 'DELETE' }).catch(() => null)
      if (!response?.ok) {
        const body = (await response?.json().catch(() => null)) as { details?: { reason?: unknown } } | null
        const reason = typeof body?.details?.reason === 'string' ? body.details.reason : null
        toast.error(
          isProjectClosedBody(body)
            ? t('errors.projectClosed')
            : reason === 'folder-contents-protected'
              ? t('workspace.deleteFolderProtected')
              : response?.status === 502
                ? t('workspace.deleteFolderIndexDown')
                : t('workspace.deleteFolderError')
        )
        return false
      }
      const answer = (await response.json().catch(() => ({}))) as { documentsMoved?: number; purgeAfter?: string }
      if (holds(folders, folder.id, selectedFolderId)) {
        leaving.current = selectedFolderId
        onSelectFolder(folder.parentId ?? null, { replace: true })
      }
      await Promise.all([load(), reloadFiles(true)])
      if (binHref) {
        toast.success(
          t('workspace.binFolderDone', {
            name: folder.name,
            date: answer.purgeAfter ? formatDate(answer.purgeAfter, locale) : '—',
          }),
          {
            ...undoToast(t('folders.moveUndo'), () => restoreBinned(folder)),
            cancel: { label: t('workspace.openBin'), onClick: () => router.push(binHref) },
          }
        )
        return true
      }
      toast.success(
        answer.documentsMoved
          ? t('workspace.deleteFolderMoved', { count: String(answer.documentsMoved), parent })
          : t('workspace.deleteFolderDone', { name: folder.name })
      )
      return true
    },
    [foldersUrl, binHref, t, locale, router, folders, selectedFolderId, onSelectFolder, load, reloadFiles, restoreBinned]
  )

  const remove = useCallback(
    async (folderId: string) => {
      const folder = folders.find((f) => f.id === folderId)
      if (!folder) return false
      const parent = folder.parentId
        ? (folders.find((f) => f.id === folder.parentId)?.name ?? t('folders.allFiles'))
        : t('folders.allFiles')
      const question = binHref
        ? t('workspace.binFolderConfirm', { name: folder.name })
        : t('workspace.deleteFolderConfirm', { name: folder.name, parent })
      return new Promise<boolean>((resolve) =>
        setDeleteConfirm({
          question,
          toBin: Boolean(binHref),
          confirm: async () => {
            resolve(await deleteNow(folder, parent))
            setDeleteConfirm(null)
          },
          cancel: () => {
            setDeleteConfirm(null)
            resolve(false)
          },
        })
      )
    },
    [folders, binHref, t, deleteNow]
  )

  const unknown = selectedFolderId !== null && !folders.some((folder) => folder.id === selectedFolderId)
  const [reread, setReread] = useState<string | null>(null)
  const dropSelection = useStableCallback(() => {
    toast.error(t('folders.gone'), { id: 'folder-gone' })
    onSelectFolder(null, { replace: true })
  })
  useEffect(() => {
    if (selectedFolderId !== leaving.current) leaving.current = null
    if (!unknown || !hasAnswer || error || selectedFolderId === leaving.current) return
    if (reread !== selectedFolderId) void load().finally(() => setReread(selectedFolderId))
    else if (!isLoading) dropSelection()
  }, [unknown, hasAnswer, error, selectedFolderId, reread, isLoading, load, dropSelection])

  const isFirstLoad = isLoading && !hasAnswer

  const hide = useCallback((folderIds: readonly string[]) => {
    const gone = new Set(folderIds)
    setFolders((prev) => prev.filter((folder) => !gone.has(folder.id)))
  }, [])
  return { folders, rootAccess, isLoading, isFirstLoad, error, load, create, createFolder, rename, describe, move, remove, hide, isMoving, deleteConfirm }
}

'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { fetchCopyTargets } from '@/lib/projects/document-copy-runs/client'
import type { CopyTarget, CopyTargetOption } from '@/lib/projects/document-copy-runs/types'
import type { FolderItem } from '../file-types'
import type { FolderCreate } from '../components/folder-picker-create'
import { shelfFoldersUrl } from '../lib/copy-shelf'
import { shelfRefusalOf } from '../lib/move-refusal'

export interface CopyTargets {
  targets: readonly CopyTargetOption[] | null
  failed: boolean
  retry: () => void
}

export function useCopyTargets(enabled: boolean): CopyTargets {
  const [targets, setTargets] = useState<readonly CopyTargetOption[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || failed) return
    let live = true
    fetchCopyTargets().then(
      (list) => live && setTargets(list.targets),
      () => live && setFailed(true)
    )
    return () => {
      live = false
    }
  }, [enabled, failed])
  const retry = useCallback(() => setFailed(false), [])
  return { targets, failed, retry }
}

export interface ShelfFolders {
  folders: readonly FolderItem[]
  loading: boolean
  error: boolean
  folderCreate: FolderCreate
}

export function useShelfFolders(target: CopyTarget | null): ShelfFolders | null {
  const t = useTranslations(filesCopy)
  const url = target ? shelfFoldersUrl(target) : null
  const [state, setState] = useState<{ url: string | null; folders: FolderItem[]; rootAccess: 'read' | 'write'; error: boolean }>({
    url: null,
    folders: [],
    rootAccess: 'write',
    error: false,
  })
  useEffect(() => {
    if (!url) return
    let live = true
    fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Failed to load folders (${response.status})`)
        return (await response.json()) as { folders?: FolderItem[]; rootAccess?: 'read' | 'write' }
      })
      .then(
        (data) => live && setState({ url, folders: data.folders ?? [], rootAccess: data.rootAccess === 'read' ? 'read' : 'write', error: false }),
        () => live && setState({ url, folders: [], rootAccess: 'write', error: true })
      )
    return () => {
      live = false
    }
  }, [url])

  const create = useCallback(
    async (name: string, parentId: string | null): Promise<{ id: string } | null> => {
      if (!url) return null
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, ...(parentId ? { parentId } : {}) }),
      }).catch(() => null)
      if (!response?.ok) {
        const parent = parentId ? (state.folders.find((folder) => folder.id === parentId)?.name ?? '') : t('folders.allFiles')
        toast.error(response && (await shelfRefusalOf(response)) === 'nameTaken' ? t('folders.nameTaken', { name, parent }) : t('workspace.createFolderError'))
        return null
      }
      const { folder } = (await response.json()) as { folder: FolderItem }
      setState((now) => (now.url === url ? { ...now, folders: [...now.folders, folder] } : now))
      return folder
    },
    [url, state.folders, t]
  )
  const mayCreateIn = useCallback(
    (folderId: string | null) =>
      folderId === null ? state.rootAccess === 'write' : state.folders.find((folder) => folder.id === folderId)?.access !== 'read',
    [state.folders, state.rootAccess]
  )
  const folderCreate = useMemo(() => ({ create, mayCreateIn }), [create, mayCreateIn])

  if (!url) return null
  const current = state.url === url
  return {
    folders: current ? state.folders : [],
    loading: !current,
    error: current && state.error,
    folderCreate,
  }
}

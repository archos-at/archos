'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { MAIL_ENTRY_PARAM } from '../components/mail-thread/mail-thread-model'
import type { FileItem } from '../file-types'
import { refreshedFileFields } from '../lib/file-item'
import type { FileShelf } from '../lib/file-shelf'
import { clearDocumentLocus } from '../lib/document-locus'
import { backLandsOn } from '@/lib/navigation/history-step'
import { clearReviewParams, readDocumentBack } from '../lib/open-review'
import { useFilePreviewStore, type FilePreviewContext } from '../stores/file-preview-store'

export interface PreviewHandlers {
  onRenamed: (fileId: string, displayName: string | null) => void
  onDeleted: (fileId: string) => void
  onReingested: (fileId: string, status: string) => void
  onTagsUpdated: (fileId: string, tags: string[], topics?: string[]) => void
  onOpenDocument: (fileId: string) => void
  onRevisionChanged: NonNullable<FilePreviewContext['onRevisionChanged']>
  onLifecycleChanged: NonNullable<FilePreviewContext['onLifecycleChanged']>
  onMarksChanged: NonNullable<FilePreviewContext['onMarksChanged']>
}

export function usePreviewChannel(
  shelf: FileShelf,
  files: readonly FileItem[],
  handlers: PreviewHandlers
) {
  const storeFileId = useFilePreviewStore((state) => state.file?.id ?? null)
  const storeParked = useFilePreviewStore(
    (state) => state.file !== null && !state.handoff && (state.hidden || state.mode !== 'modal')
  )
  const [dialogHeld, setDialogHeld] = useState<FileItem | null>(null)
  const viaStore = shelf.preview.kind === 'store'
  const dialogFile = viaStore ? null : dialogHeld
  const parkedId = viaStore && storeParked ? storeFileId : null
  const openId = viaStore ? (storeParked ? null : storeFileId) : (dialogFile?.id ?? null)
  const projectName = shelf.preview.kind === 'store' ? shelf.preview.projectName : undefined

  const context = useCallback(
    (): FilePreviewContext => ({
      projectId: shelf.projectId ?? undefined,
      projectName,
      scope: shelf.documentScope,
      shelf: shelf.source === 'project' ? 'project' : shelf.source === 'office' ? 'office_shelf' : null,
      canManage: shelf.canManage,
      canCollaborate: shelf.canCollaborate,
      showModels: shelf.showModels,
      lifecyclePermissions: shelf.lifecyclePermissions,
      viewerUserId: shelf.currentUserId,
      ...handlers,
    }),
    [shelf, projectName, handlers]
  )

  const open = useCallback(
    (file: FileItem) => {
      if (!viaStore) {
        setDialogHeld(file)
        return
      }
      const store = useFilePreviewStore.getState()
      if (store.file?.id === file.id && storeParked) store.reveal(context())
      else store.open(file, 'modal', context())
    },
    [viaStore, storeParked, context]
  )

  const show = useCallback(() => {
    if (viaStore) useFilePreviewStore.getState().reveal(context())
  }, [viaStore, context])

  const close = useCallback(() => {
    if (viaStore) useFilePreviewStore.getState().close()
    else setDialogHeld(null)
  }, [viaStore])

  const drop = useCallback(
    (fileId: string) => {
      if (viaStore) useFilePreviewStore.getState().drop(fileId)
      else setDialogHeld((held) => (held?.id === fileId ? null : held))
    },
    [viaStore]
  )

  useEffect(() => {
    if (viaStore) return
    setDialogHeld((held) => (held ? (files.find((f) => f.id === held.id) ?? held) : held))
  }, [viaStore, files])

  const patchHeld = useCallback(
    (fileId: string, patch: Partial<FileItem>) => {
      if (viaStore) {
        const store = useFilePreviewStore.getState()
        if (store.file?.id === fileId) store.patchFile(patch)
        return
      }
      setDialogHeld((held) => (held?.id === fileId ? { ...held, ...patch } : held))
    },
    [viaStore]
  )

  useEffect(() => {
    if (!viaStore) return
    const store = useFilePreviewStore.getState()
    const held = store.file
    const fresh = held && files.find((f) => f.id === held.id)
    if (!held || !fresh) return
    const patch = refreshedFileFields(held, fresh)
    if (patch) store.patchFile(patch)
  }, [viaStore, files])

  return { openId, parkedId, open, show, close, drop, dialogFile, patchHeld }
}

export function useDocParamSync({
  openId,
  parkedId,
  files,
  onUrlOpen,
  onUrlShow,
  onUrlClose,
}: {
  openId: string | null
  parkedId: string | null
  files: readonly FileItem[]
  onUrlOpen: (id: string) => void
  onUrlShow: () => void
  onUrlClose: () => void
}): void {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const docParam = searchParams?.get('doc')
  const previousDocRef = useRef<string | null>(null)
  const previousOpenRef = useRef<string | null>(null)

  useEffect(
    () => () => {
      previousDocRef.current = null
      previousOpenRef.current = null
    },
    []
  )

  useEffect(() => {
    const wanted = docParam ?? null
    const urlMoved = previousDocRef.current !== wanted
    const previewMoved = previousOpenRef.current !== openId
    previousOpenRef.current = openId

    if (wanted === openId) {
      previousDocRef.current = wanted
      return
    }

    if (previewMoved) {
      previousDocRef.current = wanted
      const back = openId === null ? readDocumentBack(searchParams) : null
      if (back) {
        if (backLandsOn(back)) router.back()
        else router.replace(back, { scroll: false })
        return
      }
      const params = clearDocumentLocus(clearReviewParams(new URLSearchParams(searchParams?.toString() ?? '')))
      params.delete(MAIL_ENTRY_PARAM)
      const path = pathname ?? ''
      if (openId === null) {
        params.delete('doc')
        const query = params.toString()
        router.replace(query ? `${path}?${query}` : path, { scroll: false })
      } else {
        params.set('doc', openId)
        router.push(`${path}?${params.toString()}`, { scroll: false })
      }
      return
    }

    if (!urlMoved) return

    if (wanted === null) {
      previousDocRef.current = wanted
      onUrlClose()
      return
    }
    if (wanted === parkedId) {
      previousDocRef.current = wanted
      onUrlShow()
      return
    }
    if (!files.some((file) => file.id === wanted)) return
    previousDocRef.current = wanted
    onUrlOpen(wanted)
  }, [docParam, openId, parkedId, files, onUrlOpen, onUrlShow, onUrlClose, pathname, router, searchParams])
}

'use client'

import { useCallback, useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { MAIL_ENTRY_PARAM } from '../components/mail-thread/mail-thread-model'
import type { FileItem } from '../file-types'
import { refreshedFileFields } from '../lib/file-item'
import { mayChangeFile, type FileShelf } from '../lib/file-shelf'
import { clearDocumentLocus } from '../lib/document-locus'
import type { PageShelfFacts } from '@/lib/pages/shelf-facts-wire'
import { afterLayerSteps } from '@/shared/navigation/layer-steps'
import { backLandsOn } from '@/lib/navigation/history-step'
import { clearReviewParams, readDocumentBack } from '../lib/open-review'
import { useFilePreviewStore, type FilePreviewContext } from '../stores/file-preview-store'

export interface PreviewHandlers {
  onRenamed: (fileId: string, displayName: string | null) => void
  onDeleted: (fileId: string) => void
  onMoved: (fileId: string, folderId: string | null) => void
  onArranged: (fileId: string, facts: PageShelfFacts) => void
  onCopy: NonNullable<FilePreviewContext['onCopy']>
  onReingested: (fileId: string, status: string) => void
  onTagsUpdated: (fileId: string, tags: string[], topics?: string[]) => void
  onOpenDocument: (fileId: string) => void
  onRevisionChanged: NonNullable<FilePreviewContext['onRevisionChanged']>
  onLifecycleChanged: NonNullable<FilePreviewContext['onLifecycleChanged']>
  onMarksChanged: NonNullable<FilePreviewContext['onMarksChanged']>
}

function shelfPreviewContext(shelf: FileShelf, handlers: PreviewHandlers, file: FileItem): FilePreviewContext {
  return {
    projectId: shelf.projectId ?? undefined,
    projectName: shelf.projectName,
    scope: shelf.documentScope,
    shelf: shelf.source === 'project' ? 'project' : shelf.source === 'office' ? 'office_shelf' : null,
    canManage: mayChangeFile(shelf, file),
    canCollaborate: shelf.canCollaborate,
    showModels: shelf.showModels,
    lifecyclePermissions: shelf.lifecyclePermissions,
    viewerUserId: shelf.currentUserId,
    ...handlers,
  }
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
  const parkedId = storeParked ? storeFileId : null
  const openId = storeParked ? null : storeFileId

  const context = useCallback((file: FileItem): FilePreviewContext => shelfPreviewContext(shelf, handlers, file), [shelf, handlers])

  const open = useCallback((file: FileItem) => useFilePreviewStore.getState().reveal(file, context(file)), [context])

  const show = useCallback(() => {
    const held = useFilePreviewStore.getState().file
    if (held) useFilePreviewStore.getState().reveal(held, context(held))
  }, [context])

  const close = useCallback(() => useFilePreviewStore.getState().close(), [])

  const drop = useCallback((fileId: string) => useFilePreviewStore.getState().drop(fileId), [])

  const patchHeld = useCallback(
    (fileId: string, patch: Partial<FileItem>) => useFilePreviewStore.getState().patchFile(fileId, patch),
    []
  )

  useEffect(() => {
    const store = useFilePreviewStore.getState()
    const held = store.file
    const fresh = held && files.find((f) => f.id === held.id)
    if (!held || !fresh) return
    const patch = refreshedFileFields(held, fresh)
    if (patch) store.patchFile(held.id, patch)
  }, [files])

  return { openId, parkedId, open, show, close, drop, patchHeld }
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
  const writtenRef = useRef<string[]>([])
  const unwritten = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      unwritten.current?.()
      previousDocRef.current = null
      previousOpenRef.current = null
      writtenRef.current = []
    },
    []
  )

  useEffect(() => {
    const wanted = docParam ?? null
    const urlMoved = previousDocRef.current !== wanted
    const previewMoved = previousOpenRef.current !== openId
    previousOpenRef.current = openId
    const written = urlMoved && wanted !== null ? writtenRef.current.indexOf(wanted) : -1
    if (written !== -1) writtenRef.current = writtenRef.current.slice(written + 1)
    else if (urlMoved && wanted === null) writtenRef.current = []

    if (wanted === openId) {
      previousDocRef.current = wanted
      return
    }

    if (previewMoved) {
      previousDocRef.current = wanted
      unwritten.current?.()
      const write = (move: () => void): void => {
        unwritten.current = afterLayerSteps(move)
      }
      const back = openId === null ? readDocumentBack(searchParams) : null
      if (back) {
        write(() => (backLandsOn(back) ? router.back() : router.replace(back, { scroll: false })))
        return
      }
      const params = clearDocumentLocus(clearReviewParams(new URLSearchParams(searchParams?.toString() ?? '')))
      params.delete(MAIL_ENTRY_PARAM)
      const path = pathname ?? ''
      if (openId === null) {
        params.delete('doc')
        const query = params.toString()
        write(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }))
      } else {
        params.set('doc', openId)
        writtenRef.current.push(openId)
        const href = `${path}?${params.toString()}`
        if (useFilePreviewStore.getState().steppedTo === openId) write(() => router.replace(href, { scroll: false }))
        else router.push(href, { scroll: false })
      }
      return
    }

    if (!urlMoved) return
    if (written !== -1) {
      previousDocRef.current = wanted
      return
    }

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

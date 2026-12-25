'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useStableCallback } from '@/hooks/use-stable-callback'
import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'
import type { FileItem } from '../file-types'
import type { FileShelf } from '../lib/file-shelf'
import { useCompareParam } from './use-compare-param'
import type { CopyItems } from './use-copy-run'
import { useModelLink } from './use-model-link'
import { useDocParamSync, usePreviewChannel, type PreviewHandlers } from './use-preview-channel'
import type { FileWorkspaceListing } from './use-file-workspace-listing'

export function useFileWorkspacePreview({ shelf, state, copyItems }: { shelf: FileShelf; state: FileWorkspaceListing; copyItems: CopyItems }) {
  const { files, setFiles, reloadSummary, reloadQuietly, pagedView, linked, listing, search } = state
  const hits = search.semantic.hits
  const openable = useMemo(() => {
    const listed = new Set(files.map((file) => file.id))
    const elsewhere = hits.filter((hit) => !listed.has(hit.id))
    return elsewhere.length === 0 ? files : [...files, ...elsewhere]
  }, [files, hits])
  const patchHeldRef = useRef<(fileId: string, patch: Partial<FileItem>) => void>(() => undefined)
  const patchFile = useCallback(
    (fileId: string, patch: Partial<FileItem>) => {
      setFiles((prev) => (prev.some((f) => f.id === fileId) ? prev.map((f) => (f.id === fileId ? { ...f, ...patch } : f)) : prev))
      patchHeldRef.current(fileId, patch)
    },
    [setFiles]
  )

  const onCopy = useStableCallback(copyItems)
  const openableRef = useRef(openable)
  const openRef = useRef<(file: FileItem) => void>(() => undefined)
  const dropRef = useRef<(fileId: string) => void>(() => undefined)
  const handlers = useMemo<PreviewHandlers>(
    () => ({
      onOpenDocument: (id) => {
        const file = openableRef.current.find((candidate) => candidate.id === id)
        if (file) openRef.current(file)
      },
      onRevisionChanged: (id, revision) => patchFile(id, { revision }),
      onReingested: (id, status) => patchFile(id, { status, errorMessage: null }),
      onTagsUpdated: (id, tags, topics) => patchFile(id, topics === undefined ? { tags } : { tags, topics }),
      onLifecycleChanged: (id, summary: { versionState: DocumentVersionState; versionCount: number }) =>
        patchFile(id, summary),
      onMarksChanged: (id, marks) => patchFile(id, { marks }),
      onDeleted: (id) => {
        setFiles((prev) => prev.filter((f) => f.id !== id))
        dropRef.current(id)
        void reloadSummary()
      },
      onRenamed: (id, displayName) => {
        const facts = openableRef.current.find((file) => file.id === id)?.revisionFacts
        patchFile(id, { displayName, ...(facts && { revisionFacts: { ...facts, fileNameSaysIndex: undefined } }) })
      },
      onMoved: (id, folderId) => {
        patchFile(id, { folderId })
        reloadQuietly()
      },
      onArranged: (id, pageFacts) => patchFile(id, { pageFacts, editedAt: pageFacts.editedAt }),
      onCopy,
    }),
    [patchFile, setFiles, reloadSummary, reloadQuietly, onCopy]
  )

  const channel = usePreviewChannel(shelf, files, handlers)
  const compareElement = useCompareParam(files, linked.settled || (!pagedView && listing.complete))
  useEffect(() => {
    openableRef.current = openable
    openRef.current = channel.open
    patchHeldRef.current = channel.patchHeld
    dropRef.current = channel.drop
  })
  useModelLink({ enabled: shelf.showModels, files: openable, projectId: shelf.projectId, openId: channel.openId, open: channel.open })

  const handleSelectFile = useCallback(
    (id: string | null) => {
      if (id === null) return channel.close()
      const file = openable.find((candidate) => candidate.id === id)
      if (!file) return
      channel.open(file)
    },
    [openable, channel]
  )
  const selectFileRef = useRef(handleSelectFile)
  useEffect(() => {
    selectFileRef.current = handleSelectFile
  }, [handleSelectFile])
  const selectFile = useCallback((id: string | null) => selectFileRef.current(id), [])
  useDocParamSync({
    openId: channel.openId,
    parkedId: channel.parkedId,
    files: openable,
    onUrlOpen: handleSelectFile,
    onUrlShow: channel.show,
    onUrlClose: channel.close,
  })
  return {
    handlers,
    channel,
    compareElement,
    selectFile,
  }
}

'use client'

import { useEffect } from 'react'
import type { FileItem } from '../file-types'
import { useFilePreviewStore, type PreviewWalk } from '../stores/file-preview-store'

export interface PreviewSteps {
  position: number
  total: number | null
  previous?: () => void
  next?: () => void
}

export function previewStepsOf(walk: PreviewWalk | null, openId: string | null): PreviewSteps | null {
  const at = walk && openId !== null ? walk.files.findIndex((file) => file.id === openId) : -1
  if (!walk || at === -1) return null
  const to = (file: FileItem | undefined) => {
    if (!file) return undefined
    return () => {
      walk.open(file.id)
      useFilePreviewStore.setState({ steppedTo: file.id })
    }
  }
  return {
    position: at + 1,
    total: walk.complete ? walk.files.length : null,
    previous: to(walk.files[at - 1]),
    next: to(walk.files[at + 1]),
  }
}

export interface MoreFiles {
  hasMore: boolean
  moreError: boolean
  loadMore: () => void
}

export function usePreviewWalk(
  files: readonly FileItem[],
  openId: string | null,
  open: (fileId: string) => void,
  more?: MoreFiles
): void {
  const hasMore = more?.hasMore === true
  useEffect(() => {
    useFilePreviewStore.setState({ walk: { files, complete: !hasMore, open } })
  }, [files, hasMore, open])
  useEffect(() => () => useFilePreviewStore.setState({ walk: null }), [])

  const atTheEnd = openId !== null && files[files.length - 1]?.id === openId
  const wantsMore = atTheEnd && hasMore && !more?.moreError
  const loadMore = more?.loadMore
  useEffect(() => {
    if (wantsMore) loadMore?.()
  }, [wantsMore, loadMore])
}

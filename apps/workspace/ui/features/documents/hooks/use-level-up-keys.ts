'use client'

import { useEffect, type RefObject } from 'react'
import type { FolderNavigation } from '../lib/file-browser-contract'
import { typingInto } from './use-selection-gestures'

type LevelKey = Pick<KeyboardEvent, 'key' | 'altKey' | 'metaKey' | 'ctrlKey' | 'shiftKey'>

export function isLevelUpKey(event: LevelKey, selecting = false): boolean {
  if (event.shiftKey || event.ctrlKey) return false
  if (event.key === 'Backspace') return !selecting && !event.altKey && !event.metaKey
  return event.key === 'ArrowUp' && (event.altKey || event.metaKey)
}

export function useLevelUpKeys(
  root: RefObject<HTMLElement | null>,
  folderNav: Pick<FolderNavigation, 'folders' | 'currentFolderId' | 'onNavigate'> | undefined,
  enabled: boolean,
  selecting = false
): void {
  const currentFolderId = folderNav?.currentFolderId ?? null
  const parentId =
    currentFolderId === null ? null : (folderNav?.folders.find((folder) => folder.id === currentFolderId)?.parentId ?? null)
  const onNavigate = folderNav?.onNavigate

  useEffect(() => {
    if (!enabled || !onNavigate || currentFolderId === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isLevelUpKey(event, selecting)) return
      const target = event.target
      const inPane = target === document.body || (target instanceof Node && root.current?.contains(target) === true)
      if (!inPane || typingInto(target)) return
      event.preventDefault()
      onNavigate(parentId)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [enabled, onNavigate, currentFolderId, parentId, root, selecting])
}

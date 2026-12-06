'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { readDrop } from '../lib/dropped-entries'
import { LEGACY_FOLDER_DRAG_TYPE } from './legacy-drag-types'
import { useDragEnd } from './use-drag-end'
import { documentIdsOf, documentKey, folderIdsOf, folderKey, isSelectionKey, type SelectionKey } from '../lib/selection-key'

export const DOCUMENT_DRAG_TYPE = 'application/x-document-id'
export const DOCUMENT_IDS_DRAG_TYPE = 'application/x-document-ids'
export const FOLDER_DRAG_TYPE = 'application/x-folder-id'
export const SELECTION_DRAG_TYPE = 'application/x-selection-keys'

const FOLDER_DRAG_TYPES = [FOLDER_DRAG_TYPE, LEGACY_FOLDER_DRAG_TYPE]

const dragTypes = (dataTransfer: DataTransfer | null): string[] =>
  dataTransfer ? Array.from(dataTransfer.types ?? []) : []

export function isExternalFileDrag(dataTransfer: DataTransfer | null): boolean {
  return dragTypes(dataTransfer).includes('Files')
}

export function draggedFolderId(dataTransfer: DataTransfer | null): string | null {
  const types = dragTypes(dataTransfer)
  for (const folderType of FOLDER_DRAG_TYPES) {
    const prefix = `${folderType}:`
    const carrier = types.find((type) => type.startsWith(prefix))
    if (carrier) return carrier.slice(prefix.length)
  }
  return null
}

export type DropHow = 'move' | 'copy'

export type DropDocuments = (items: readonly SelectionKey[], folderId: string | null, how?: DropHow) => void

export function dropHowOf(event: { altKey: boolean }): DropHow {
  return event.altKey ? 'copy' : 'move'
}

export interface InternalDragSource {
  kind: 'document' | 'folder'
  id: string
  from: string | null
  carriedFolderIds?: readonly string[]
}

let internalDrag: InternalDragSource | null = null

const endInternalDrag = (): void => {
  internalDrag = null
  window.removeEventListener('drop', endAfterThisEvent, true)
  window.removeEventListener('dragend', endAfterThisEvent, true)
  window.removeEventListener('pointermove', endInternalDrag, true)
}

const endAfterThisEvent = (): void => {
  setTimeout(endInternalDrag, 0)
}

const beginInternalDrag = (source: InternalDragSource): void => {
  internalDrag = source
  window.addEventListener('drop', endAfterThisEvent, true)
  window.addEventListener('dragend', endAfterThisEvent, true)
  requestAnimationFrame(() => {
    if (internalDrag) window.addEventListener('pointermove', endInternalDrag, true)
  })
}

export function isInternalDragActive(): boolean {
  return internalDrag !== null
}

export function internalDragSource(): InternalDragSource | null {
  return internalDrag
}

export interface DocumentDragGroup {
  keysWith: (key: SelectionKey) => readonly SelectionKey[]
  label: (count: number) => string
}

export const DocumentDragGroupContext = createContext<DocumentDragGroup | null>(null)

function showCountAsDragImage(event: React.DragEvent, label: string): void {
  const ghost = document.createElement('div')
  ghost.textContent = label
  ghost.className = 'bg-sheet text-foreground shadow-md rounded-full px-3 py-1.5 text-sm font-medium'
  Object.assign(ghost.style, { position: 'fixed', top: '-1000px', left: '-1000px', whiteSpace: 'nowrap' })
  document.body.appendChild(ghost)
  event.dataTransfer.setDragImage(ghost, -12, -12)
  setTimeout(() => ghost.remove(), 0)
}

export interface DraggedFile {
  filename: string
  contentType?: string | null
}

export function downloadUrlOf(documentId: string, file: DraggedFile, origin: string): string {
  const name = file.filename.replace(/[:\n\r]/g, '_')
  const type = file.contentType || 'application/octet-stream'
  return `${type}:${name}:${origin}/api/documents/${encodeURIComponent(documentId)}/download?redirect=1`
}

export function documentDragProps(
  documentId: string,
  from: string | null = null,
  group: DocumentDragGroup | null = null,
  file: DraggedFile | null = null
) {
  return {
    draggable: true,
    onDragStart: (event: React.DragEvent) => {
      const keys = group?.keysWith(documentKey(documentId)) ?? [documentKey(documentId)]
      const ids = documentIdsOf(keys)
      event.dataTransfer.setData(DOCUMENT_DRAG_TYPE, documentId)
      if (ids.length > 1) event.dataTransfer.setData(DOCUMENT_IDS_DRAG_TYPE, JSON.stringify(ids))
      if (keys.length > 1) {
        event.dataTransfer.setData(SELECTION_DRAG_TYPE, JSON.stringify(keys))
        if (group) showCountAsDragImage(event, group.label(keys.length))
      } else if (file) {
        event.dataTransfer.setData('DownloadURL', downloadUrlOf(documentId, file, window.location.origin))
      }
      event.dataTransfer.effectAllowed = 'copyMove'
      beginInternalDrag({ kind: 'document', id: documentId, from, carriedFolderIds: folderIdsOf(keys) })
    },
    onDragEnd: endInternalDrag,
  }
}

export function useFolderDragProps(folderId: string, parentId: string | null, enabled: boolean) {
  const group = useContext(DocumentDragGroupContext)
  return enabled ? folderDragProps(folderId, parentId, group) : {}
}

export function useDocumentDragProps(documentId: string, from: string | null, enabled: boolean, file: DraggedFile | null = null) {
  const group = useContext(DocumentDragGroupContext)
  if (enabled) return documentDragProps(documentId, from, group, file)
  return file ? downloadOnlyDragProps(documentId, file) : {}
}

export function downloadOnlyDragProps(documentId: string, file: DraggedFile) {
  return {
    draggable: true,
    onDragStart: (event: React.DragEvent) => {
      event.dataTransfer.setData('DownloadURL', downloadUrlOf(documentId, file, window.location.origin))
      event.dataTransfer.effectAllowed = 'copy'
    },
  }
}

export function draggedDocumentIds(dataTransfer: DataTransfer): string[] {
  const many = dataTransfer.getData(DOCUMENT_IDS_DRAG_TYPE)
  if (many) {
    try {
      const parsed: unknown = JSON.parse(many)
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((id) => typeof id === 'string')) return parsed
    } catch {}
  }
  const one = dataTransfer.getData(DOCUMENT_DRAG_TYPE)
  return one ? [one] : []
}

export function draggedItems(dataTransfer: DataTransfer): SelectionKey[] {
  const many = dataTransfer.getData(SELECTION_DRAG_TYPE)
  if (many) {
    try {
      const parsed: unknown = JSON.parse(many)
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((key) => isSelectionKey(key))) return parsed
    } catch {}
  }
  return draggedDocumentIds(dataTransfer).map(documentKey)
}

export function folderDragProps(folderId: string, parentId: string | null = null, group: DocumentDragGroup | null = null) {
  return {
    draggable: true,
    onDragStart: (event: React.DragEvent) => {
      const keys = group?.keysWith(folderKey(folderId)) ?? [folderKey(folderId)]
      if (group && keys.length > 1) {
        event.dataTransfer.setData(DOCUMENT_DRAG_TYPE, '')
        event.dataTransfer.setData(SELECTION_DRAG_TYPE, JSON.stringify(keys))
        showCountAsDragImage(event, group.label(keys.length))
      } else {
        event.dataTransfer.setData(FOLDER_DRAG_TYPE, folderId)
        event.dataTransfer.setData(`${FOLDER_DRAG_TYPE}:${folderId}`, '')
      }
      event.dataTransfer.effectAllowed = 'copyMove'
      event.stopPropagation()
      beginInternalDrag({ kind: 'folder', id: folderId, from: parentId, carriedFolderIds: folderIdsOf(keys) })
    },
    onDragEnd: endInternalDrag,
  }
}

export interface FileDropAim {
  folderId: string | null
  refusal: string | null
}

export const SPRING_OPEN_MS = 800

interface UseFolderDropTargetOptions {
  onDropDocument: DropDocuments
  onDropFolder?: (draggedFolderId: string, parentId: string | null) => void
  canAcceptFolder?: (draggedFolderId: string, targetFolderId: string | null) => boolean | string
  folderId: string | null
  disabled?: boolean
  onDropFiles?: (files: File[], info: { truncated: boolean; unreadable: number }, folderId: string | null) => void
  refusal?: string | null
  onFileAim?: (aim: FileDropAim | null) => void
  onSpringOpen?: () => void
  onlyFromElsewhere?: boolean
}

type Incoming = 'files' | 'document' | 'folder'

export function useFolderDropTarget({
  onDropDocument,
  onDropFolder,
  canAcceptFolder,
  folderId,
  disabled = false,
  onDropFiles,
  refusal = null,
  onFileAim,
  onSpringOpen,
  onlyFromElsewhere = false,
}: UseFolderDropTargetOptions) {
  const [isOver, setIsOver] = useState(false)
  const [carriedRefusal, setCarriedRefusal] = useState<string | null>(null)
  const carried = useRef<string | null>(null)
  const latest = useRef({ onFileAim, onSpringOpen })
  latest.current = { onFileAim, onSpringOpen }
  const insideRef = useRef<Incoming | null>(null)
  const springTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const disarm = useCallback(() => {
    if (springTimer.current) clearTimeout(springTimer.current)
    springTimer.current = null
  }, [])
  const leave = useCallback(() => {
    disarm()
    if (insideRef.current === 'files') latest.current.onFileAim?.(null)
    insideRef.current = null
    carried.current = null
    setCarriedRefusal(null)
    setIsOver(false)
  }, [disarm])
  useDragEnd(isOver, leave)
  useEffect(
    () => () => {
      disarm()
      if (insideRef.current === 'files') latest.current.onFileAim?.(null)
    },
    [disarm]
  )

  const incoming = useCallback(
    (event: React.DragEvent): Incoming | null => {
      if (isExternalFileDrag(event.dataTransfer)) return onDropFiles ? 'files' : null
      if (disabled) return null
      const types = dragTypes(event.dataTransfer)
      const source = internalDragSource()
      if (onlyFromElsewhere && (!source || source.from === folderId)) return null
      if (types.includes(DOCUMENT_DRAG_TYPE)) {
        const carriedFolders = source?.carriedFolderIds ?? []
        if (canAcceptFolder && carriedFolders.some((carriedId) => canAcceptFolder(carriedId, folderId) === false)) return null
        return 'document'
      }
      if (!onDropFolder || !FOLDER_DRAG_TYPES.some((folderType) => types.includes(folderType))) return null
      const dragged = draggedFolderId(event.dataTransfer)
      if (!dragged) return null
      const verdict = canAcceptFolder ? canAcceptFolder(dragged, folderId) : true
      if (verdict === false) return null
      carried.current = typeof verdict === 'string' ? verdict : null
      return 'folder'
    },
    [disabled, onDropFiles, onDropFolder, canAcceptFolder, folderId, onlyFromElsewhere]
  )

  const arm = useCallback(() => {
    if (!latest.current.onSpringOpen) return
    disarm()
    springTimer.current = setTimeout(() => {
      springTimer.current = null
      leave()
      latest.current.onSpringOpen?.()
    }, SPRING_OPEN_MS)
  }, [disarm, leave])

  const refusalFor = (kind: Incoming, how: DropHow): string | null =>
    refusal ?? (kind === 'folder' && how === 'move' ? carried.current : null)

  return {
    isOver,
    refuses: isOver && Boolean(refusal ?? carriedRefusal),
    dropProps: {
      onDragOver: (event: React.DragEvent) => {
        const kind = incoming(event)
        if (!kind) return
        event.preventDefault()
        event.stopPropagation()
        const how = kind === 'files' ? 'move' : dropHowOf(event)
        const refused = refusalFor(kind, how)
        event.dataTransfer.dropEffect = refused ? 'none' : kind === 'files' || how === 'copy' ? 'copy' : 'move'
        if (refused !== carriedRefusal && kind === 'folder') setCarriedRefusal(how === 'move' ? carried.current : null)
        if (insideRef.current) return
        insideRef.current = kind
        if (kind === 'files') latest.current.onFileAim?.({ folderId, refusal })
        arm()
        setIsOver(true)
      },
      onDragLeave: (event: React.DragEvent) => {
        if (!isExternalFileDrag(event.dataTransfer)) event.stopPropagation()
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        leave()
      },
      onDrop: (event: React.DragEvent) => {
        const kind = incoming(event)
        if (!kind) return
        event.preventDefault()
        event.stopPropagation()
        const how = kind === 'files' ? 'move' : dropHowOf(event)
        const refused = refusalFor(kind, how)
        leave()
        if (refused) {
          if (kind !== 'files') toast.error(refused)
          return
        }
        if (kind === 'files') {
          void readDrop(event.dataTransfer).then(({ files, truncated, unreadable }) => {
            if (files.length > 0 || truncated || unreadable > 0) onDropFiles?.(files, { truncated, unreadable }, folderId)
          })
          return
        }
        if (kind === 'document') {
          const items = draggedItems(event.dataTransfer)
          if (items.length > 0) onDropDocument(items, folderId, how)
          return
        }
        const dragged =
          event.dataTransfer.getData(FOLDER_DRAG_TYPE) || event.dataTransfer.getData(LEGACY_FOLDER_DRAG_TYPE)
        if (dragged && how === 'copy') onDropDocument([folderKey(dragged)], folderId, 'copy')
        else if (dragged) onDropFolder?.(dragged, folderId)
      },
    },
  }
}

'use client'

import { memo, useCallback, useMemo, type ReactNode } from 'react'
import type { FileItem } from '../file-types'
import { FileCard, type FileCardProps } from './file-card'
import { AssignmentFaces } from './assignment-faces'
import { opensInNewTabOnMiddleClick } from '../lib/explorer-link'
import { documentKey, type SelectionKey } from '../lib/selection-key'

export type FileCardRenderer = (
  file: FileItem,
  extra?: { match?: FileCardProps['match']; where?: string }
) => ReactNode

interface FileTileProps {
  file: FileItem
  isSelected: boolean
  onSelectFile: (id: string | null) => void
  locale: string
  match?: FileCardProps['match']
  showAssignment: boolean
  renderActions?: (file: FileItem) => ReactNode
  wrapFile?: (file: FileItem, node: ReactNode) => ReactNode
  draggable: boolean
  where?: string
  onShowInFolder?: (file: FileItem) => void
  selecting: boolean
  checked: boolean
  onToggle: (key: SelectionKey) => void
}

export const FileTile = memo(function FileTile({
  file,
  isSelected,
  onSelectFile,
  locale,
  match,
  showAssignment,
  renderActions,
  wrapFile,
  draggable,
  selecting,
  checked,
  onToggle,
  where,
  onShowInFolder,
}: FileTileProps): ReactNode {
  const onSelect = useCallback(
    () => (selecting ? onToggle(documentKey(file.id)) : onSelectFile(file.id)),
    [selecting, onToggle, onSelectFile, file.id]
  )
  const onAuxClick = useMemo(() => opensInNewTabOnMiddleClick({ folderId: file.folderId, documentId: file.id }), [file.folderId, file.id])
  const onWhere = useCallback(() => onShowInFolder?.(file), [onShowInFolder, file])
  const card = (
    <FileCard
      file={file}
      isSelected={isSelected}
      onSelect={onSelect}
      onAuxClick={onAuxClick}
      locale={locale}
      match={match}
      footerLead={showAssignment && file.assignees?.length ? <AssignmentFaces assignees={file.assignees} /> : undefined}
      actions={renderActions?.(file)}
      draggable={draggable}
      selection={selecting ? { checked } : undefined}
      where={where}
      onWhere={onShowInFolder && !selecting ? onWhere : undefined}
    />
  )
  return wrapFile ? wrapFile(file, card) : card
})

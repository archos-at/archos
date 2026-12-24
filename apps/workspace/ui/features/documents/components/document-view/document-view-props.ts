import type { ReactNode } from 'react'
import type { MarkTally } from '@/lib/annotations/types'
import type { DocumentLifecyclePermission, DocumentVersionState } from '@/lib/documents/lifecycle-types'
import type { RevisionLinks } from '@/lib/documents/revision-links'
import type { PageShelfFacts } from '@/lib/pages/shelf-facts-wire'
import type { CopyItems } from '../../hooks/use-copy-run'
import type { CanvasQuestion } from '../../lib/canvas-turn-client'
import type { DocumentScope } from '../document-actions'
import type { FileItem } from '../project-file-workspace'
import type { ViewPlacement } from './view-layout'

export interface DocumentViewProps {
  file: FileItem
  placement: ViewPlacement
  projectId?: string
  projectName?: string
  canManage?: boolean
  onClose?: () => void
  onExpand?: () => void
  onReingested?: (fileId: string, status: string) => void
  onTagsUpdated?: (fileId: string, tags: string[], topics?: string[]) => void
  onOpenDocument?: (fileId: string) => void
  onRevisionChanged?: (fileId: string, revision: RevisionLinks | null) => void
  showMetadataPanel?: boolean
  /** False while the host keeps the view mounted off screen (a parked preview). */
  visible?: boolean
  showModels?: boolean
  scope?: DocumentScope
  shelf?: CanvasQuestion['shelf']
  onRenamed?: (fileId: string, displayName: string | null) => void
  onDeleted?: (fileId: string) => void
  onMoved?: (fileId: string, folderId: string | null) => void
  onArranged?: (fileId: string, facts: PageShelfFacts) => void
  onCopy?: CopyItems
  canCollaborate?: boolean
  lifecyclePermissions?: readonly DocumentLifecyclePermission[]
  viewerUserId?: string | null
  onLifecycleChanged?: (
    fileId: string,
    summary: { versionState: DocumentVersionState; versionCount: number },
  ) => void
  onMarksChanged?: (fileId: string, marks: MarkTally | null) => void
  onAssigneesChanged?: (assignees: FileItem['assignees']) => void
  detailsLead?: ReactNode
}

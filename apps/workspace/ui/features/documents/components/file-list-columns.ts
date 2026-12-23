import type { FileItem } from './project-file-workspace'
import { hasUnconfirmedNewer, isOlderRevisionEntry } from './revision-badge'
import { isPageFile } from '../document-kind'
import { documentBadgeState } from '../lib/document-lifecycle'
import { printedRevisionCode } from '@/lib/documents/revision-facts'

export interface FileListColumns {
  index: boolean
  approval: boolean
  responsible: boolean
  pages: boolean
  size: boolean
}

export function approvalSubjectOf(file: FileItem) {
  return {
    versionState: file.versionState ?? null,
    versionCount: file.versionCount ?? null,
    lifecycle: file.lifecycle ?? undefined,
    authoredBy: file.authoredBy ?? null,
    arrivesByItself: Boolean(file.modelCopy),
    isPage: isPageFile(file),
  }
}

export const indexCodeOf = (file: Pick<FileItem, 'revisionFacts'>): string | null => printedRevisionCode(file.revisionFacts?.revision)

export function listColumns(files: readonly FileItem[]): FileListColumns {
  return {
    index: files.some((file) => indexCodeOf(file) !== null),
    approval: files.some((file) => isOlderRevisionEntry(file) || hasUnconfirmedNewer(file) || documentBadgeState(approvalSubjectOf(file)) !== null),
    responsible: files.some((file) => (file.assignees?.length ?? 0) > 0),
    pages: files.some((file) => file.pageCount !== null && file.pageCount !== undefined),
    size: files.some((file) => typeof file.fileSize === 'number'),
  }
}

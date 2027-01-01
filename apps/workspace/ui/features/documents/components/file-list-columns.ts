import type { FileItem } from './project-file-workspace'
import { hasUnconfirmedNewer, isOlderRevisionEntry } from './revision-badge'
import { isPageFile } from '../document-kind'
import { decidedOf, documentBadgeState, type DocumentVersionBadgeSubject } from '../lib/document-lifecycle'
import { printedRevisionCode } from '@/lib/documents/revision-facts'

export interface FileListColumns {
  index: boolean
  approval: boolean
  responsible: boolean
  pages: boolean
  size: boolean
}

/** The one way from a file to what its badge says: a model's copy names no approval, only what somebody decided on it. */
export function approvalSubjectOf(file: FileItem): DocumentVersionBadgeSubject {
  const lifecycle = file.lifecycle ?? undefined
  if (file.modelCopy) return { modelCopy: file.modelCopy, decided: decidedOf(file.versionState), lifecycle }
  return {
    modelCopy: null,
    versionState: file.versionState ?? null,
    versionCount: file.versionCount ?? null,
    lifecycle,
    authoredBy: file.authoredBy ?? null,
    isPage: isPageFile(file),
  }
}

export const indexCodeOf = (file: Pick<FileItem, 'revisionFacts'>): string | null => printedRevisionCode(file.revisionFacts?.revision)

/** The day the plan's title block prints, not the day the file arrived. */
export const planDayOf = (file: Pick<FileItem, 'revisionFacts'>): string | null => file.revisionFacts?.revisionDate ?? null

export function listColumns(files: readonly FileItem[]): FileListColumns {
  return {
    index: files.some((file) => indexCodeOf(file) !== null),
    approval: files.some((file) => isOlderRevisionEntry(file) || hasUnconfirmedNewer(file) || documentBadgeState(approvalSubjectOf(file)) !== null),
    responsible: files.some((file) => (file.assignees?.length ?? 0) > 0),
    pages: files.some((file) => file.pageCount !== null && file.pageCount !== undefined),
    size: files.some((file) => typeof file.fileSize === 'number'),
  }
}

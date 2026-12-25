import { PERSONAL_SHELF_PATH } from '@/components/shell/rail-mode'
import type { CopyTarget, CopyTargetOption } from '@/lib/projects/document-copy-runs/types'
import { OFFICE_SHELF_ENDPOINTS, PERSONAL_SHELF_ENDPOINTS, projectEndpoints, type FileShelf } from './file-shelf'

export interface CopyPlace {
  target: CopyTarget
  shelfName: string
}

export function copyTargetOfShelf(shelf: Pick<FileShelf, 'source' | 'projectId'>): CopyTarget | null {
  if (shelf.source === 'project') return shelf.projectId ? { scope: 'project', projectId: shelf.projectId } : null
  return { scope: shelf.source === 'office' ? 'office_shelf' : 'personal' }
}

export function copyTargetKey(target: CopyTarget): string {
  return target.scope === 'project' ? `project:${target.projectId}` : target.scope
}

export function copyTargetOfOption(option: CopyTargetOption): CopyTarget {
  return option.scope === 'project' ? { scope: 'project', projectId: option.projectId } : { scope: option.scope }
}

export function shelfFoldersUrl(target: CopyTarget): string {
  if (target.scope === 'project') return projectEndpoints(target.projectId).folders
  return target.scope === 'office_shelf' ? OFFICE_SHELF_ENDPOINTS.folders : PERSONAL_SHELF_ENDPOINTS.folders
}

export function shelfFilesPath(target: CopyTarget): string {
  if (target.scope === 'project') return `/app/projects/${encodeURIComponent(target.projectId)}/files`
  return target.scope === 'office_shelf' ? '/app/office-shelf' : PERSONAL_SHELF_PATH
}

export const hrefOnShelf = (target: CopyTarget, documentId: string): string => `${shelfFilesPath(target)}?doc=${encodeURIComponent(documentId)}`

export function copyPlaceHref(target: CopyTarget, folderId: string | null): string {
  const path = shelfFilesPath(target)
  return folderId ? `${path}?folder=${encodeURIComponent(folderId)}` : path
}

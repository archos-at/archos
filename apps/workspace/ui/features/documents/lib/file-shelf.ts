import type { ActionMenuEntry } from '@/components/ui/action-menu'
import type { DocumentScope } from '../components/document-actions'
import type { FileItem } from '../file-types'
import type { UploadFilesOptions } from '../hooks/use-file-upload'
import type { DocumentNameMatch, RevisionCandidateMatch } from '@/lib/documents/name-probe-types'
import type { LiveShelf } from '@/lib/documents/shelf-live-events'
import type { DocumentLifecyclePermission } from '@/lib/documents/lifecycle-types'
import type { TrackedFile } from '../types'
import type { UploadRefusal } from '../validation'
import { isPageFile, type ListedDocument } from '../document-kind'

export interface ShelfUploadApi {
  uploadFiles: (files: File[], options?: UploadFilesOptions) => Promise<number>
  isUploading: boolean
  trackedFiles: TrackedFile[]
  error: string | null
  clearError: () => void
  retryFile: (fileId: string) => Promise<void>
  cancelFile: (fileId: string) => void
  cancelUpload: () => void
  dismissFiles: (fileIds: string[]) => void
  refusalOf: (file: File) => UploadRefusal | null
}

export interface ShelfUploadInput {
  collectionName: string | undefined
  folderId: string | undefined
  onComplete: () => void
}

export interface ShelfEndpoints {
  list: string
  listParams?: Record<string, string>
  folders: string
  search: string
  searchBody?: Record<string, unknown>
}

export interface ShelfFolderAccess {
  projectId: string
  canManage: boolean
  initialRootAccess: FolderAccessLevel
}

export type FolderAccessLevel = 'read' | 'write'

export interface FileShelf {
  source: 'project' | 'office' | 'personal'
  documentScope: DocumentScope
  endpoints: ShelfEndpoints
  projectId: string | null
  collectionName?: string
  canManage: boolean
  folderAccess?: ShelfFolderAccess
  bin?: { href: string }
  openPoints?: { href: string }
  inboundMail?: { href: string; waiting: number | null; more: boolean; openAddress: () => void }
  canCollaborate: boolean
  currentUserId?: string
  askAbout?: (file: FileItem) => void
  fileActions?: (file: FileItem) => readonly ActionMenuEntry[]
  useUpload: (input: ShelfUploadInput) => ShelfUploadApi
  takeMailArchives?: (archives: File[]) => void
  openMailImport?: () => void
  probeNames: (names: readonly string[]) => Promise<DocumentNameMatch[]>
  probeRevisions: (names: readonly string[], landsIn: ReadonlyMap<string, string | null>) => Promise<RevisionCandidateMatch[]>
  handoverKey?: string
  projectName?: string
  messages: {
    dropToUpload: string
    ingestionComplete: (name: string) => string
  }
  showModels: boolean
  lifecyclePermissions?: readonly DocumentLifecyclePermission[]
}

type KeptShelf = Pick<FileShelf, 'source' | 'canManage'>

/** The pages of the office library belong to everyone in the office; its files and folders to who manages it. */
export const mayWritePages = ({ source, canManage }: KeptShelf): boolean => canManage || source === 'office'

export const mayChangeFile = (shelf: KeptShelf, file: ListedDocument): boolean => shelf.canManage || (mayWritePages(shelf) && isPageFile(file))

const SHELF_SEARCH_BODY = { kinds: ['document'], facets: false } as const

export function projectSearchScope(projectId: string): Pick<ShelfEndpoints, 'search' | 'searchBody'> {
  return { search: `/api/search?projectId=${encodeURIComponent(projectId)}`, searchBody: SHELF_SEARCH_BODY }
}

export const OFFICE_SHELF_SEARCH_SCOPE: Pick<ShelfEndpoints, 'search' | 'searchBody'> = {
  search: '/api/search?scope=office_shelf',
  searchBody: SHELF_SEARCH_BODY,
}

export function projectEndpoints(projectId: string): ShelfEndpoints {
  return {
    list: '/api/documents',
    listParams: { projectId },
    folders: `/api/projects/${projectId}/folders`,
    ...projectSearchScope(projectId),
  }
}

export const OFFICE_SHELF_ENDPOINTS: ShelfEndpoints = {
  list: '/api/documents',
  listParams: { scope: 'office_shelf' },
  folders: '/api/office-shelf/folders',
  ...OFFICE_SHELF_SEARCH_SCOPE,
}

export const PERSONAL_SHELF_ENDPOINTS: ShelfEndpoints = {
  list: '/api/documents',
  listParams: { scope: 'personal' },
  folders: '/api/personal-shelf/folders',
  search: '/api/search?scope=personal',
  searchBody: SHELF_SEARCH_BODY,
}

export function liveShelfOf({ source, projectId, currentUserId }: Pick<FileShelf, 'source' | 'projectId' | 'currentUserId'>): LiveShelf | null {
  if (projectId) return { kind: 'project', projectId }
  if (source !== 'personal') return { kind: 'office_shelf' }
  return currentUserId ? { kind: 'personal', userId: currentUserId } : null
}

import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { entryIdsForDocuments } from '@/lib/base-knowledge/store/document-entries'
import { withTenant } from '@/lib/db/tenant-context'
import { storedContentType } from '@/lib/documents/preview-types'
import type { ShelvedDocument } from '@/lib/documents/shelved-document'
import { mailThreadsOfDocuments } from '@/lib/mail-thread/document-threads'
import { isPage } from '@/lib/pages/page-document'
import { isPictureType } from '@/lib/pages/page-pictures'
import { officeFolderPaths } from './folder-paths'
import { isUnderStandardsRoot } from './standards-folder'

export interface ArrivingFile {
  name: string
  type: string
}

async function normFolderIds(organizationId: string, folderIds: readonly (string | null)[]): Promise<ReadonlySet<string>> {
  const asked = [...new Set(folderIds)].filter((id) => id !== null)
  const folders = await withTenant({ organizationId }, () => officeFolderPaths(organizationId, asked))
  return new Set(folders.filter(({ path }) => isUnderStandardsRoot(path)).map(({ id }) => id))
}

export async function isOfficeNorm({ id, organizationId, folderId }: Pick<ShelvedDocument, 'id' | 'organizationId' | 'folderId'>): Promise<boolean> {
  return (await normFolderIds(organizationId, [folderId])).size > 0 || (await entryIdsForDocuments(organizationId, [id])).size > 0
}

/** Whether these are all pages of the office library, which everyone in the office writes; its files, folders and norms are kept by who manages it. */
export async function areOfficePages(documents: readonly ShelvedDocument[]): Promise<boolean> {
  const [first] = documents
  if (!first || !documents.every((document) => document.scope === 'office_shelf' && isPage(document))) return false
  const { organizationId } = first
  const ids = documents.map(({ id }) => id)
  const [norms, normFolders, mails] = await Promise.all([
    entryIdsForDocuments(organizationId, ids),
    normFolderIds(organizationId, documents.map(({ folderId }) => folderId)),
    withTenant({ organizationId }, () => mailThreadsOfDocuments(organizationId, ids)),
  ])
  return norms.size === 0 && normFolders.size === 0 && mails.size === 0
}

/** Whether new files are pages, or pictures for one, that land outside the norms. */
export async function joinOfficePages(organizationId: string, files: readonly ArrivingFile[], folderId: string | null): Promise<boolean> {
  const joins = (file: ArrivingFile): boolean => {
    const contentType = storedContentType(file)
    return isPage({ filename: file.name, contentType }) || isPictureType(contentType ?? '')
  }
  return files.length > 0 && files.every(joins) && (await normFolderIds(organizationId, [folderId])).size === 0
}

export async function mayWriteOfficeDocument(session: AuthorizedSession, document: ShelvedDocument): Promise<boolean> {
  return canManageOfficeShelf(session) || areOfficePages([document])
}

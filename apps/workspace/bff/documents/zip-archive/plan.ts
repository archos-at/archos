import 'server-only'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { withTenant } from '@/lib/db/tenant-context'
import { officeShelfHiddenFolderIds } from '@/lib/office-shelf/folder-service'
import { isPage } from '@/lib/pages/page-document'
import { memberReader } from '../document-reader'
import { requirePersonalShelfDoor } from '../personal-shelf-door'
import { outsideHiddenFolders } from '../repository/list'
import { OFFICE_SHELF, personalShelf, projectShelf, shelfDocumentWhere, shelfFolderWhere, type DocumentShelf } from '../shelf'
import { documentVisibleTo } from '../visibility'
import { folderLayout, selectionLayout, subtreeOf, zipSegment, type ZipDocument, type ZipFolder, type ZipLayout } from './paths'
import { ZIP_MAX_BYTES, ZIP_MAX_FILES, ZIP_MAX_PAGES, type ZipRefusal, type ZipRequest } from './zip-request'

export interface ZipPlan extends ZipLayout {
  name: string
  bytes: number
}

export class ZipRefusedError extends ApiError {
  constructor(readonly reason: ZipRefusal, message: string) {
    super(reason === 'nothing-to-download' ? 422 : 413, 'ZIP_REFUSED', message, {
      reason,
      maxFiles: ZIP_MAX_FILES,
      maxPages: ZIP_MAX_PAGES,
      maxBytes: ZIP_MAX_BYTES,
    })
  }
}

export function zipShelf(request: Pick<ZipRequest, 'scope' | 'projectId'>, userId: string): DocumentShelf {
  if (request.scope === 'office_shelf') return OFFICE_SHELF
  if (request.scope === 'personal') return personalShelf(userId)
  if (!request.projectId) throw new NotFoundError()
  return projectShelf(request.projectId)
}

async function hiddenFoldersOf(session: AuthorizedSession, shelf: DocumentShelf): Promise<string[]> {
  switch (shelf.kind) {
    case 'project':
      await requireProjectAccess(session, shelf.projectId, 'project:view')
      return getHiddenFolderIds(session, shelf.projectId)
    case 'office_shelf':
      return officeShelfHiddenFolderIds(session)
    case 'personal':
      requirePersonalShelfDoor(session)
      return []
  }
}

async function readFolders(organizationId: string, shelf: DocumentShelf, hidden: ReadonlySet<string>): Promise<ZipFolder[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ id: projectFolders.id, parentId: projectFolders.parentId, name: projectFolders.name })
      .from(projectFolders)
      .where(shelfFolderWhere(shelf, organizationId))
  )
  return rows.filter((row) => !hidden.has(row.id))
}

async function readDocuments(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  hiddenFolderIds: readonly string[],
  narrowed: { documentIds: readonly string[] } | { folderIds: readonly string[] }
): Promise<ZipDocument[]> {
  const { organizationId } = session
  const within = 'documentIds' in narrowed ? inArray(documents.id, [...narrowed.documentIds]) : inArray(documents.folderId, [...narrowed.folderIds])
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: documents.id,
        filename: documents.filename,
        displayName: documents.displayName,
        folderId: documents.folderId,
        fileSize: documents.fileSize,
        contentType: documents.contentType,
        authoredBy: documents.authoredBy,
        scope: documents.scope,
      })
      .from(documents)
      .where(
        and(
          shelfDocumentWhere(shelf, organizationId),
          within,
          eq(documents.lifecycle, 'active'),
          ne(documents.status, 'quarantined'),
          ...outsideHiddenFolders(hiddenFolderIds),
          documentVisibleTo(memberReader(session.userId))
        )
      )
      .orderBy(asc(documents.createdAt), asc(documents.id))
      .limit(ZIP_MAX_FILES + 1)
  )
  return rows.map((row) => ({ ...row, isPage: isPage(row) }))
}

export function checkedPlan(name: string, layout: ZipLayout): ZipPlan {
  if (layout.entries.length === 0) throw new ZipRefusedError('nothing-to-download', 'There is no file here to download')
  if (layout.entries.length > ZIP_MAX_FILES) {
    throw new ZipRefusedError('too-many-files', `A ZIP holds at most ${ZIP_MAX_FILES} files`)
  }
  if (layout.entries.filter((entry) => entry.isPage).length > ZIP_MAX_PAGES) {
    throw new ZipRefusedError('too-many-pages', `A ZIP holds at most ${ZIP_MAX_PAGES} pages, each drawn as a PDF`)
  }
  const bytes = layout.entries.reduce((sum, entry) => sum + entry.size, 0)
  if (bytes > ZIP_MAX_BYTES) throw new ZipRefusedError('too-large', `A ZIP holds at most ${ZIP_MAX_BYTES} bytes`)
  return { ...layout, name, bytes }
}

export async function planZip(session: AuthorizedSession, request: ZipRequest): Promise<ZipPlan> {
  const shelf = zipShelf(request, session.userId)
  const hiddenFolderIds = await hiddenFoldersOf(session, shelf)
  const folders = await readFolders(session.organizationId, shelf, new Set(hiddenFolderIds))
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  if ('documentIds' in request) {
    const roots = (request.folderIds ?? []).flatMap((folderId) => byId.get(folderId) ?? [])
    const subtrees = [...new Map(roots.flatMap((root) => subtreeOf(root.id, folders)).map((folder) => [folder.id, folder])).values()]
    const picked = request.documentIds.length > 0 ? await readDocuments(session, shelf, hiddenFolderIds, { documentIds: request.documentIds }) : []
    const inside = subtrees.length > 0 ? await readDocuments(session, shelf, hiddenFolderIds, { folderIds: subtrees.map((folder) => folder.id) }) : []
    const found = [...new Map([...picked, ...inside].map((document) => [document.id, document])).values()]
    return checkedPlan(`${zipSegment(request.name)}.zip`, selectionLayout(found, byId, subtrees))
  }
  const root = byId.get(request.folderId)
  if (!root) throw new NotFoundError('Folder not found')
  const subtree = subtreeOf(root.id, folders)
  const found = await readDocuments(session, shelf, hiddenFolderIds, { folderIds: subtree.map((folder) => folder.id) })
  return checkedPlan(`${zipSegment(root.name)}.zip`, folderLayout(root, subtree, found, byId))
}

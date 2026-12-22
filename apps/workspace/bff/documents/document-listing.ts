import 'server-only'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentAuthor } from '@/lib/db/schema/documents'
import { toListedDocuments, toListedLevelPage, type ListedDocument, type ListedLevelPage } from './shelf-listing'
import { projectShelf } from './shelf'
import type { DocumentLevelQuery } from './list-query'
import { asRead } from './repository/levels'
import { type CompleteLevelPage, listDocumentLevelPage, findProjectDocumentsByFilenames, findProjectDocumentsByNames, type DocumentNameMatchRow } from './repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'

export async function listDocumentsPage(
  session: AuthorizedSession,
  projectId: string,
  options: { authoredBy?: DocumentAuthor; includeArchived?: boolean; level: DocumentLevelQuery },
  complete: CompleteLevelPage = asRead
): Promise<ListedLevelPage> {
  await requireProjectAccess(session, projectId, 'project:view')
  const reader = await shelfReaderFor(session, { scope: 'project', projectId })
  const shelf = projectShelf(projectId)
  const filters = {
    hiddenFolderIds: await getHiddenFolderIds(session, projectId),
    reader,
    authoredBy: options.authoredBy,
    includeArchived: options.includeArchived,
    level: options.level,
  }
  const levelPage = await listDocumentLevelPage(shelf, session.organizationId, filters)
  return toListedLevelPage(session, await complete(levelPage, shelf, session.organizationId, filters), reader)
}

export async function resolveProjectDocumentsByName(
  session: AuthorizedSession,
  projectId: string,
  filenames: readonly string[]
): Promise<ListedDocument[]> {
  await requireProjectAccess(session, projectId, 'project:view')
  const reader = await shelfReaderFor(session, { scope: 'project', projectId })
  const rows = await findProjectDocumentsByFilenames(projectId, session.organizationId, filenames, {
    hiddenFolderIds: await getHiddenFolderIds(session, projectId),
    reader,
  })
  return toListedDocuments(session, rows, reader)
}

export async function probeProjectDocumentNames(
  session: AuthorizedSession,
  projectId: string,
  names: readonly string[]
): Promise<DocumentNameMatchRow[]> {
  await requireProjectAccess(session, projectId, 'project:view')
  return findProjectDocumentsByNames(projectId, session.organizationId, names, {
    hiddenFolderIds: await getHiddenFolderIds(session, projectId),
    reader: await shelfReaderFor(session, { scope: 'project', projectId }),
  })
}

export type { ListedDocument }

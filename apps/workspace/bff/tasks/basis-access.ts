import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { clearanceOf, clearanceOfMember, computeFolderAccess, loadCustomFolderTree, type FolderClearance } from '@/lib/authz/folder-access'
import { memberReader } from '@/lib/documents/visibility'
import type { TaskGrounding } from './grounding'
import { groundingDocumentIds, readableDocuments, type ReadableDocument } from './grounding-store'
import { findSubjectDocumentPlaces } from './repository'

export type ReadableBasis = Map<string, ReadableDocument>

export interface BasisReader {
  organizationId: string
  userId: string
  projectId: string
  clearance: () => Promise<FolderClearance>
}

type Grounding = Pick<TaskGrounding, 'documents' | 'guidelines'> | null | undefined

export function sessionBasisReader(session: AuthorizedSession, projectId: string): BasisReader {
  const { organizationId, userId } = session
  return { organizationId, userId, projectId, clearance: () => clearanceOf(session, projectId) }
}

export function memberBasisReader(organizationId: string, userId: string, projectId: string): BasisReader {
  return { organizationId, userId, projectId, clearance: () => clearanceOfMember(organizationId, userId, projectId) }
}

async function visibleFolders(reader: BasisReader, documents: readonly ReadableDocument[]): Promise<(folderId: string | null) => boolean> {
  if (documents.every((doc) => doc.folderId === null)) return () => true
  const folders = await loadCustomFolderTree(reader.organizationId, reader.projectId)
  if (!folders) return () => true
  return computeFolderAccess(folders, await reader.clearance(), '').isVisible
}

export async function readableBasis(reader: BasisReader, groundings: readonly Grounding[]): Promise<ReadableBasis> {
  const ids = groundings.flatMap(groundingDocumentIds)
  const found = await readableDocuments(reader.organizationId, memberReader(reader.userId), ids)
  const ofProject = [...found.values()].filter((doc) => doc.projectId === reader.projectId)
  const isVisible = await visibleFolders(reader, ofProject)
  return new Map(
    [...found].filter(([, doc]) => doc.projectId === null || (doc.projectId === reader.projectId && isVisible(doc.folderId))),
  )
}

export async function withKeptHidden(
  reader: BasisReader,
  edited: TaskGrounding | null,
  stored: TaskGrounding | null | undefined,
): Promise<TaskGrounding | null> {
  const storedIds = groundingDocumentIds(stored)
  if (!stored || storedIds.length === 0) return edited
  const [readable, places] = await Promise.all([
    readableBasis(reader, [stored]),
    findSubjectDocumentPlaces(reader.organizationId, storedIds),
  ])
  const hidden = (id: string): boolean => places.has(id) && !readable.has(id)
  const documents = stored.documents.filter((doc) => hidden(doc.documentId))
  const guidelines = stored.guidelines.filter((guideline) => guideline.kind === 'document' && hidden(guideline.id))
  if (documents.length + guidelines.length === 0) return edited
  return {
    documents: [...(edited?.documents ?? []), ...documents],
    guidelines: [...(edited?.guidelines ?? []), ...guidelines],
  }
}

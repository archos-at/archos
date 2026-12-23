import 'server-only'
import { ConversationConfinedError } from '@/lib/api/errors'
import { errorsCopy } from '@/i18n/namespaces/errors'
import type { Locale } from '@/i18n/config'
import { asShelf } from '@/lib/source-kinds'
import { folderTree, readableByEveryMember } from '@/lib/authz/folder-access'
import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import { internalRead } from '@/lib/documents/document-reader'
import { findProjectDocumentsByFilenames } from '@/lib/documents/repository'
import type { PlanDocument } from '@/lib/runs/plan-documents'
import { recordedRestrictedFolders, recordedSourceProjects } from './restricted-use'
import { personalUseOf } from './personal-use'
import { personalShelfCollectionName } from '@/lib/personal-shelf/collection'

export type ConfinedAction = ConversationConfinedError['action']

export const AGENT_REFUSAL_LOCALE: Locale = 'de'

export function confinementRefusal(action: ConfinedAction, locale: Locale): ConversationConfinedError {
  return new ConversationConfinedError(action, errorsCopy.messages[locale].confinement[action])
}

export interface FilingRelease {
  lift(conversationId: string, locale: Locale, destination: FilingDestination, refusal: ConversationConfinedError): Promise<void>
}

export interface ConversationOrigin {
  conversationId: string | null
  locale: Locale
  release?: FilingRelease
}

async function originFolders(origin: ConversationOrigin, organizationId: string): Promise<string[]> {
  if (!origin.conversationId) return []
  return recordedRestrictedFolders(origin.conversationId, organizationId)
}

async function originProjects(origin: ConversationOrigin, organizationId: string): Promise<string[]> {
  if (!origin.conversationId) return []
  return recordedSourceProjects(origin.conversationId, organizationId)
}

async function originPersonalUse(origin: ConversationOrigin, organizationId: string) {
  if (!origin.conversationId) return null
  return personalUseOf(organizationId, origin.conversationId)
}

export async function requireNoPersonalEgress(origin: ConversationOrigin, organizationId: string): Promise<void> {
  const personal = await originPersonalUse(origin, organizationId)
  if (personal) throw confinementRefusal(personal.shelf ? 'personalShelf' : 'connector', origin.locale)
}

export async function requireMayLeaveConversation(
  origin: ConversationOrigin,
  organizationId: string,
  action: Exclude<ConfinedAction, 'filing' | 'planDocument' | 'taskBasis' | 'personalShelf' | 'connector'>
): Promise<void> {
  await requireNoPersonalEgress(origin, organizationId)
  const [folders, projects] = await Promise.all([
    originFolders(origin, organizationId),
    originProjects(origin, organizationId),
  ])
  if (folders.length > 0 || projects.length > 0) throw confinementRefusal(action, origin.locale)
}

export interface FilingDestination {
  organizationId: string
  projectId: string | null
  projectCollection: string
  folderId: string | null
}

const RELEASABLE: ReadonlySet<ConfinedAction> = new Set(['filing', 'connector'])

export async function requireMayFileFrom(origin: ConversationOrigin, destination: FilingDestination): Promise<void> {
  try {
    await requireFilingWithinSources(origin, destination)
  } catch (error) {
    const releasable = error instanceof ConversationConfinedError && RELEASABLE.has(error.action)
    if (!releasable || !origin.release || !origin.conversationId) throw error
    await origin.release.lift(origin.conversationId, origin.locale, destination, error)
  }
}

async function requireFilingWithinSources(origin: ConversationOrigin, destination: FilingDestination): Promise<void> {
  const { organizationId, projectId } = destination
  const personal = await originPersonalUse(origin, organizationId)
  const intoOwnShelf =
    typeof personal?.ownerId === 'string' &&
    projectId === null &&
    destination.projectCollection === personalShelfCollectionName(organizationId, personal.ownerId)
  if (personal?.shelf && !intoOwnShelf) throw confinementRefusal('personalShelf', origin.locale)
  if ((await originProjects(origin, organizationId)).length > 0) throw confinementRefusal('filing', origin.locale)
  await requireFilingWithinFolders(origin, destination)
  if (personal?.connectors && !intoOwnShelf) throw confinementRefusal('connector', origin.locale)
}

async function requireFilingWithinFolders(origin: ConversationOrigin, destination: FilingDestination): Promise<void> {
  const { organizationId, projectId, folderId } = destination
  const required = await originFolders(origin, organizationId)
  if (required.length === 0) return
  if (projectId === null || folderId === null) throw confinementRefusal('filing', origin.locale)
  const tree = folderTree(await listProjectFolderTree(organizationId, projectId))
  const path = new Set<string>()
  for (let current = tree.get(folderId); current && !current.deleted && !path.has(current.id); ) {
    path.add(current.id)
    current = current.parentId ? tree.get(current.parentId) : undefined
  }
  if (required.every((source) => path.has(source))) return
  throw confinementRefusal('filing', origin.locale)
}

export async function folderRestrictsReading(
  organizationId: string,
  projectId: string | null,
  folderId: string | null
): Promise<boolean> {
  if (projectId === null || folderId === null) return false
  const tree = folderTree(await listProjectFolderTree(organizationId, projectId))
  return !readableByEveryMember(tree, folderId)
}


export async function requirePlanDocumentsOpen(
  organizationId: string,
  projectId: string,
  documents: readonly PlanDocument[],
  locale: Locale
): Promise<void> {
  const names = documents.filter((document) => asShelf(document.shelf) !== 'office_shelf').map((document) => document.name)
  if (names.length === 0) return
  const folders = await listProjectFolderTree(organizationId, projectId)
  if (!folders.some((folder) => folder.accessMode === 'custom')) return
  const tree = folderTree(folders)
  const rows = await findProjectDocumentsByFilenames(projectId, organizationId, names, {
    includeArchived: true,
    reader: internalRead('identity'),
  })
  if (rows.some((row) => row.folderId !== null && !readableByEveryMember(tree, row.folderId))) {
    throw confinementRefusal('planDocument', locale)
  }
}

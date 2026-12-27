import 'server-only'
import { getRestrictedFolderIds } from '@/lib/authz/folder-access'
import { heldAmong } from '@/lib/base-knowledge/text-guard'
import type { DossierFact } from '@/lib/documents/dossier'
import { isSearchable, metadataOfLearned } from '@/lib/files/learned'
import { filesStatesOf } from '@/lib/files/states'
import { listReplacedDocuments, type ReplacedDocument } from './facets-repository'

export async function replacedFactsOf(organizationId: string, documentIds: readonly string[]): Promise<Map<string, DossierFact[]>> {
  const replaced = await readableByEveryoneWhoReadsTheNewer(organizationId, await listReplacedDocuments(organizationId, documentIds))
  const told = await filesStatesOf(organizationId, replaced.map(({ id }) => id))
  const facts = new Map(told.filter(isSearchable).map((older) => [older.id, metadataOfLearned(older).dossier?.facts ?? []]))
  return new Map(replaced.map(({ id, replacedBy }) => [replacedBy.id, facts.get(id) ?? []]))
}

async function readableByEveryoneWhoReadsTheNewer(organizationId: string, replaced: readonly ReplacedDocument[]): Promise<ReplacedDocument[]> {
  const inAnotherFolder = replaced.filter(({ folderId, replacedBy }) => folderId !== null && folderId !== replacedBy.folderId)
  const projectIds = new Set(inAnotherFolder.flatMap(({ projectId }) => projectId ?? []))
  const [held, ...restricted] = await Promise.all([
    heldAmong(organizationId, replaced.map(({ id }) => id)),
    ...[...projectIds].map((projectId) => getRestrictedFolderIds(organizationId, projectId)),
  ])
  const restrictedFolders = new Set(restricted.flat())
  const hidden = new Set(inAnotherFolder.filter(({ folderId }) => folderId !== null && restrictedFolders.has(folderId)).map(({ id }) => id))
  return replaced.filter(({ id }) => !held.has(id) && !hidden.has(id))
}

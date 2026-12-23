import 'server-only'
import { randomUUID } from 'node:crypto'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { folderReadOnlyError } from '@/lib/authz/folder-access'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { withTenant } from '@/lib/db/tenant-context'
import type { DocumentShelf } from '@/lib/documents/shelf'
import type { Home } from './bin-home'
import type { ShelfBinAccess } from './bin-shelf'
import { findActiveBinEntry, findLivingFolder, markFoldersBinned, type FolderBinPayload, type SubpagesInBin } from './folder-bin-repository'
import {
  emptySubpageHolder,
  insertSubpageHolder,
  listLivingSubpages,
  lockPagePlaces,
  parentOfPage,
  refileSubpages,
  reparentPages,
  type LivingSubpage,
} from './subpage-bin-repository'

export const SUBPAGES_CHANGED_REASON = 'subpages-changed'

const REFUSED = [ForbiddenError, NotFoundError, ConflictError]

export interface SubpagePlan {
  readonly pageId: string
  readonly going: ReadonlyMap<string, string | null>
  readonly staying: ReadonlySet<string>
  readonly replacedBy: string | null
}

const changedMeanwhile = (): ConflictError =>
  new ConflictError('The pages inside this page changed while it was being deleted. Please try again.', { reason: SUBPAGES_CHANGED_REASON })

export async function unlessRefused<T>(ask: () => Promise<T>): Promise<T | null> {
  try {
    return await ask()
  } catch (error) {
    if (REFUSED.some((refusal) => error instanceof refusal)) return null
    throw error
  }
}

const livingInside = (organizationId: string, shelf: DocumentShelf, pageId: string): Promise<LivingSubpage[]> =>
  withTenant({ organizationId }, () => listLivingSubpages(getDb(), shelf, organizationId, pageId))

export async function planSubpages(
  organizationId: string,
  shelf: DocumentShelf,
  pageId: string,
  assertMayGo: (subpageId: string) => Promise<void>
): Promise<SubpagePlan> {
  const going = new Map<string, string | null>()
  const staying = new Set<string>()
  for (const { id, parentId, folderId } of await livingInside(organizationId, shelf, pageId)) {
    if (parentId !== pageId && !going.has(parentId)) continue
    if (await unlessRefused(async () => (await assertMayGo(id), true))) going.set(id, folderId)
    else staying.add(id)
  }
  return { pageId, going, staying, replacedBy: null }
}

export async function planToLeaveSubpages(
  organizationId: string,
  shelf: DocumentShelf,
  pageId: string,
  replacedBy: string | null
): Promise<SubpagePlan> {
  const inside = await livingInside(organizationId, shelf, pageId)
  return {
    pageId,
    going: new Map(),
    staying: new Set(inside.filter(({ parentId }) => parentId === pageId).map(({ id }) => id)),
    replacedBy: inside.some(({ id }) => id === replacedBy) ? null : replacedBy,
  }
}

function byFolder(going: readonly LivingSubpage[]): Map<string | null, string[]> {
  const folders = new Map<string | null, string[]>()
  for (const { id, folderId } of going) folders.set(folderId, [...(folders.get(folderId) ?? []), id])
  return folders
}

function whoGoes(plan: SubpagePlan, living: readonly LivingSubpage[]): { going: LivingSubpage[]; staying: LivingSubpage[] } {
  const going: LivingSubpage[] = []
  const staying: LivingSubpage[] = []
  const gone = new Set([plan.pageId])
  for (const subpage of living) {
    if (!gone.has(subpage.parentId)) continue
    if (plan.staying.has(subpage.id)) staying.push(subpage)
    else if (plan.going.get(subpage.id) === subpage.folderId) {
      going.push(subpage)
      gone.add(subpage.id)
    } else throw changedMeanwhile()
  }
  return { going, staying }
}

export async function binSubpages(
  tx: DbExecutor,
  shelf: DocumentShelf,
  organizationId: string,
  plan: SubpagePlan,
  entry: { rootId: string; deletedBy: string; at: Date }
): Promise<SubpagesInBin | null> {
  await lockPagePlaces(tx, organizationId)
  const { going, staying } = whoGoes(plan, await listLivingSubpages(tx, shelf, organizationId, plan.pageId))
  if (going.length + staying.length === 0) return null

  const holders: SubpagesInBin['holders'] = []
  for (const [folderId, documentIds] of byFolder(going)) {
    const parent = folderId ? await findLivingFolder(tx, shelf, organizationId, folderId) : null
    if (folderId && !parent) throw changedMeanwhile()
    const id = randomUUID()
    await insertSubpageHolder(tx, shelf, organizationId, { id, parent })
    const moved = await refileSubpages(tx, shelf, organizationId, { ids: documentIds, from: folderId, to: id, at: entry.at })
    if (moved !== documentIds.length) throw changedMeanwhile()
    holders.push({ id, folderId, documentIds })
  }
  await markFoldersBinned(tx, shelf, organizationId, { ...entry, folderIds: holders.map(({ id }) => id) })

  const movedTo = plan.replacedBy ?? (await parentOfPage(tx, organizationId, plan.pageId))
  const stayed = staying.map(({ id, parentId }) => ({ id, from: parentId }))
  for (const { id, from } of stayed) await reparentPages(tx, organizationId, [id], { from, to: movedTo })
  return { pages: going.length, holders, stayed, movedTo }
}

export async function returnSubpages(
  tx: DbExecutor,
  shelf: DocumentShelf,
  organizationId: string,
  { holders, stayed, movedTo }: SubpagesInBin,
  { homeOf, at }: { homeOf: (folderId: string | null) => Promise<Home | null>; at: Date }
): Promise<void> {
  for (const { id, folderId } of holders) {
    await emptySubpageHolder(tx, shelf, organizationId, { id, home: (await homeOf(folderId))?.id ?? null, at })
  }
  if (stayed.length === 0) return
  await lockPagePlaces(tx, organizationId)
  for (const { id, from } of stayed) await reparentPages(tx, organizationId, [id], { from: movedTo, to: from })
}

export async function subpagesInEntry(organizationId: string, rootId: string, executor: DbExecutor = getDb()): Promise<SubpagesInBin | undefined> {
  const entry = await withTenant({ organizationId }, () => findActiveBinEntry(executor, organizationId, rootId))
  return (entry?.payload as Partial<FolderBinPayload> | null)?.subpages
}

export function assertMayReturnSubpages(access: ShelfBinAccess, subpages: SubpagesInBin | undefined): void {
  if (subpages?.holders.some(({ id }) => access.levelOf(id) !== 'write')) throw folderReadOnlyError()
}

export async function assertEntryNotHeld(organizationId: string, entry: { rootId: string; subpages: SubpagesInBin | undefined }): Promise<void> {
  for (const folderId of [entry.rootId, ...(entry.subpages?.holders ?? []).map(({ id }) => id)]) await assertNoActiveHold(organizationId, 'folder', folderId)
}

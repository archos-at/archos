import 'server-only'
import { and, count, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { cadModels, cadPieces, cadProjectLinks, cadStates, type CadModel, type CadState } from '@/lib/db/schema/cad'
import { projects } from '@/lib/db/schema/projects'
import { withTenant } from '@/lib/db/tenant-context'
import type { CadOwner } from '../live'
import type { CadStateFrame, CadStateList, CadStateOccasion } from './piece'

const HASHES_PER_QUERY = 1000
const BUILDING_MS = 10 * 60_000

export type ModelPlace = Pick<CadModel, 'organizationId' | 'projectId'> & { modelId: string }

const inProject = (table: typeof cadPieces | typeof cadStates | typeof cadModels, place: Pick<ModelPlace, 'organizationId' | 'projectId'>) =>
  and(eq(table.organizationId, place.organizationId), eq(table.projectId, place.projectId))
const ofModel = (place: ModelPlace) => and(inProject(cadStates, place), eq(cadStates.modelId, place.modelId))

function* inParts<T>(all: readonly T[], size = HASHES_PER_QUERY): Generator<T[]> {
  for (let from = 0; from < all.length; from += size) yield all.slice(from, from + size)
}

const namedIn = (which: SQL) => sql`(SELECT listed.value FROM ${cadStates} AS state, jsonb_each_text(state.elements) AS listed WHERE ${which})`

export const namedByNoState = (projectId: string) => sql`${cadPieces.hash} NOT IN ${namedIn(sql`state.project_id = ${projectId}`)}`

export async function findLinkedModel(owner: CadOwner, projectKey: string): Promise<CadModel | null> {
  const [row] = await withTenant(owner, () =>
    getDb()
      .select({ model: cadModels })
      .from(cadProjectLinks)
      .innerJoin(cadModels, and(eq(cadModels.id, cadProjectLinks.modelId), eq(cadModels.projectId, cadProjectLinks.projectId)))
      .innerJoin(projects, and(eq(projects.id, cadModels.projectId), isNull(projects.deletedAt)))
      .where(
        and(
          eq(cadProjectLinks.organizationId, owner.organizationId),
          eq(cadProjectLinks.userId, owner.userId),
          eq(cadProjectLinks.projectKey, projectKey),
          eq(cadProjectLinks.shares, true),
          eq(cadModels.organizationId, owner.organizationId)
        )
      )
  )
  return row?.model ?? null
}

export async function findModel(place: ModelPlace): Promise<CadModel | null> {
  const [row] = await withTenant({ organizationId: place.organizationId }, () =>
    getDb().select().from(cadModels).where(and(inProject(cadModels, place), eq(cadModels.id, place.modelId)))
  )
  return row ?? null
}

export interface ProjectModel {
  model: CadModel
  newest: Pick<CadState, 'contentHash' | 'createdAt' | 'createdBy' | 'message' | 'versionId'> | null
}

export async function listModels(organizationId: string, projectId: string): Promise<ProjectModel[]> {
  return withTenant({ organizationId }, async () => {
    const newest = getDb()
      .selectDistinctOn([cadStates.modelId], {
        modelId: cadStates.modelId,
        contentHash: cadStates.contentHash,
        createdAt: cadStates.createdAt,
        createdBy: cadStates.createdBy,
        message: cadStates.message,
        versionId: cadStates.versionId,
      })
      .from(cadStates)
      .where(and(inProject(cadStates, { organizationId, projectId }), isNotNull(cadStates.versionId)))
      .orderBy(cadStates.modelId, desc(cadStates.createdAt))
      .as('newest')
    const rows = await getDb()
      .select({ model: cadModels, newest: { contentHash: newest.contentHash, createdAt: newest.createdAt, createdBy: newest.createdBy, message: newest.message, versionId: newest.versionId } })
      .from(cadModels)
      .leftJoin(newest, eq(newest.modelId, cadModels.id))
      .where(inProject(cadModels, { organizationId, projectId }))
      .orderBy(cadModels.name, cadModels.id)
    return rows.map(({ model, newest: state }) => ({ model, newest: state?.contentHash ? (state as ProjectModel['newest']) : null }))
  })
}

export interface OfficeModel extends ProjectModel {
  copies: number
}

export async function listModelsInProjects(organizationId: string, projectIds: readonly string[]): Promise<OfficeModel[]> {
  if (projectIds.length === 0) return []
  return withTenant({ organizationId }, async () => {
    const landed = and(eq(cadStates.organizationId, organizationId), inArray(cadStates.projectId, [...projectIds]), isNotNull(cadStates.versionId))
    const [models, counted, newest] = await Promise.all([
      getDb().select().from(cadModels).where(and(eq(cadModels.organizationId, organizationId), inArray(cadModels.projectId, [...projectIds]))).orderBy(cadModels.name, cadModels.id),
      getDb().select({ modelId: cadStates.modelId, copies: count() }).from(cadStates).where(landed).groupBy(cadStates.modelId),
      getDb()
        .selectDistinctOn([cadStates.modelId], { modelId: cadStates.modelId, contentHash: cadStates.contentHash, createdAt: cadStates.createdAt, createdBy: cadStates.createdBy, message: cadStates.message, versionId: cadStates.versionId })
        .from(cadStates)
        .where(landed)
        .orderBy(cadStates.modelId, desc(cadStates.createdAt)),
    ])
    return models.map((model) => ({
      model,
      newest: newest.find(({ modelId }) => modelId === model.id) ?? null,
      copies: counted.find(({ modelId }) => modelId === model.id)?.copies ?? 0,
    }))
  })
}

/** Everything kept of one model but the model itself: its states, the elements no other model names, and which file was its. */
export async function forgetStates(place: ModelPlace): Promise<number> {
  return withTenant({ organizationId: place.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const mine = namedIn(sql`state.model_id = ${place.modelId}`)
      const others = namedIn(sql`state.project_id = ${place.projectId} AND state.model_id <> ${place.modelId}`)
      await tx.delete(cadPieces).where(and(inProject(cadPieces, place), sql`${cadPieces.hash} IN ${mine} AND ${cadPieces.hash} NOT IN ${others}`))
      const gone = await tx.delete(cadStates).where(ofModel(place)).returning({ versionId: cadStates.versionId })
      await tx.update(cadModels).set({ documentId: null }).where(and(inProject(cadModels, place), eq(cadModels.id, place.modelId)))
      return gone.filter(({ versionId }) => versionId !== null).length
    })
  )
}

export const setDocument = (place: ModelPlace, documentId: string): Promise<unknown> =>
  withTenant({ organizationId: place.organizationId }, () =>
    getDb().update(cadModels).set({ documentId }).where(and(inProject(cadModels, place), eq(cadModels.id, place.modelId)))
  )

export async function setPaused(place: ModelPlace, by: string | null, now: Date): Promise<boolean> {
  const rows = await withTenant({ organizationId: place.organizationId }, () =>
    getDb()
      .update(cadModels)
      .set({ pausedAt: by === null ? null : now, pausedBy: by, ...(by === null && { copyingSince: now }) })
      .where(and(inProject(cadModels, place), eq(cadModels.id, place.modelId)))
      .returning({ id: cadModels.id })
  )
  return rows.length > 0
}

export const restartUnpausedCopying = (organizationId: string, now: Date): Promise<unknown> =>
  withTenant({ organizationId }, () =>
    getDb().update(cadModels).set({ copyingSince: now }).where(and(eq(cadModels.organizationId, organizationId), isNull(cadModels.pausedAt)))
  )

/** Which of these the project lacks. Those it has are marked as asked for, so the sweep leaves them until their state arrives. */
export async function missingPieces(place: ModelPlace, hashes: readonly string[], now: Date): Promise<string[]> {
  const known = new Set<string>()
  await withTenant({ organizationId: place.organizationId }, async () => {
    for (const part of inParts(hashes)) {
      const rows = await getDb()
        .update(cadPieces)
        .set({ askedAt: now })
        .where(and(inProject(cadPieces, place), inArray(cadPieces.hash, part)))
        .returning({ hash: cadPieces.hash })
      for (const { hash } of rows) known.add(hash)
    }
  })
  return [...new Set(hashes)].filter((hash) => !known.has(hash))
}

export const insertPieces = (place: ModelPlace, pieces: readonly { hash: string; content: Uint8Array }[], now: Date): Promise<unknown> =>
  withTenant({ organizationId: place.organizationId }, () =>
    getDb()
      .insert(cadPieces)
      .values(pieces.map((piece) => ({ ...piece, organizationId: place.organizationId, projectId: place.projectId, askedAt: now })))
      .onConflictDoUpdate({ target: [cadPieces.projectId, cadPieces.hash], set: { askedAt: now } })
  )

export async function readPieces(place: ModelPlace, hashes: readonly string[]): Promise<Map<string, Uint8Array>> {
  const found = new Map<string, Uint8Array>()
  await withTenant({ organizationId: place.organizationId }, async () => {
    for (const part of inParts(hashes)) {
      const rows = await getDb()
        .select({ hash: cadPieces.hash, content: cadPieces.content })
        .from(cadPieces)
        .where(and(inProject(cadPieces, place), inArray(cadPieces.hash, part)))
      for (const { hash, content } of rows) found.set(hash, content)
    }
  })
  return found
}

export interface NewState {
  contentHash: string
  frame: CadStateFrame
  elements: CadStateList
  occasion: CadStateOccasion
  message: string | null
}

/** Opening a file changes nothing: a model as it was at an earlier moment is somebody's old copy, not news. */
export async function claimState(place: ModelPlace, by: string, state: NewState, now: Date): Promise<CadState | 'unchanged' | 'older'> {
  return withTenant({ organizationId: place.organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`cad_states:${place.modelId}`}, 0))`)
      await tx.delete(cadStates).where(and(ofModel(place), isNull(cadStates.versionId), lt(cadStates.createdAt, new Date(now.getTime() - BUILDING_MS))))
      const [newest] = await tx.select({ contentHash: cadStates.contentHash }).from(cadStates).where(ofModel(place)).orderBy(desc(cadStates.createdAt)).limit(1)
      if (newest?.contentHash === state.contentHash) return 'unchanged' as const
      if (state.occasion === 'opened') {
        const [earlier] = await tx.select({ id: cadStates.id }).from(cadStates).where(and(ofModel(place), eq(cadStates.contentHash, state.contentHash))).limit(1)
        if (earlier) return 'older' as const
      }
      const [row] = await tx
        .insert(cadStates)
        .values({ ...state, organizationId: place.organizationId, projectId: place.projectId, modelId: place.modelId, createdBy: by, createdAt: now })
        .returning()
      return row
    })
  )
}

export const landState = (place: ModelPlace, stateId: string, versionId: string): Promise<unknown> =>
  withTenant({ organizationId: place.organizationId }, () =>
    getDb().update(cadStates).set({ versionId }).where(and(ofModel(place), eq(cadStates.id, stateId)))
  )

export const dropState = (place: ModelPlace, stateId: string): Promise<unknown> =>
  withTenant({ organizationId: place.organizationId }, () => getDb().delete(cadStates).where(and(ofModel(place), eq(cadStates.id, stateId))))

const { elements: _elements, frame: _frame, ...LISTED } = getTableColumns(cadStates)
export type StateRow = Omit<CadState, 'elements' | 'frame'>

export const listStates = (place: ModelPlace, limit: number): Promise<StateRow[]> =>
  withTenant({ organizationId: place.organizationId }, () =>
    getDb().select(LISTED).from(cadStates).where(and(ofModel(place), isNotNull(cadStates.versionId))).orderBy(desc(cadStates.createdAt)).limit(limit)
  )

export const findStates = (place: Pick<ModelPlace, 'organizationId' | 'projectId'>, stateIds: readonly string[]): Promise<CadState[]> =>
  withTenant({ organizationId: place.organizationId }, () =>
    getDb().select().from(cadStates).where(and(inProject(cadStates, place), inArray(cadStates.id, [...stateIds]), isNotNull(cadStates.versionId)))
  )

export async function newestState(place: ModelPlace): Promise<CadState | null> {
  const [row] = await withTenant({ organizationId: place.organizationId }, () =>
    getDb().select().from(cadStates).where(and(ofModel(place), isNotNull(cadStates.versionId))).orderBy(desc(cadStates.createdAt)).limit(1)
  )
  return row ?? null
}

export async function findModelOfDocument(organizationId: string, documentId: string): Promise<CadModel | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb().select().from(cadModels).where(and(eq(cadModels.organizationId, organizationId), eq(cadModels.documentId, documentId)))
  )
  return row ?? null
}

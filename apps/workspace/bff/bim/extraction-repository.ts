import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { bimElements, bimModels } from '@/lib/db/schema/bim'
import { buildSearchKeys, buildStoredRuleInputs } from './rule-inputs'
import { BIM_MODEL_LIFECYCLE, type BimElement, type BimModelSummary, type ElementBounds } from './types'

const ELEMENT_INSERT_BATCH = 500

export interface BimModelRun {
  modelId: string
  runId: string
}

function heldBy(run: BimModelRun, organizationId: string, event: 'complete' | 'fail') {
  return and(
    eq(bimModels.id, run.modelId),
    eq(bimModels.organizationId, organizationId),
    eq(bimModels.runId, run.runId),
    or(inArray(bimModels.status, [...BIM_MODEL_LIFECYCLE.sourcesOf(event)]), eq(bimModels.newerVersion, 'reading'))
  )
}

export interface BimModelFiles {
  indexFileId: string | null
  sourceFileId: string | null
  digestFileId: string | null
  shapeFileId: string | null
  pictureFileId: string | null
}

const NO_FILES: BimModelFiles = { indexFileId: null, sourceFileId: null, digestFileId: null, shapeFileId: null, pictureFileId: null }

const fileIdsOf = (rows: readonly BimModelFiles[]): string[] =>
  rows.flatMap((row) => [row.indexFileId, row.sourceFileId, row.digestFileId, row.shapeFileId, row.pictureFileId]).filter((id): id is string => id !== null)

const FILE_COLUMNS = {
  indexFileId: bimModels.indexFileId,
  sourceFileId: bimModels.sourceFileId,
  digestFileId: bimModels.digestFileId,
  shapeFileId: bimModels.shapeFileId,
  pictureFileId: bimModels.pictureFileId,
}

/** A model that was read stays served as it is until this run completes; one that was not gives up the files of the run before. */
export async function startBimModel(input: {
  organizationId: string
  projectId: string | null
  documentId: string
}): Promise<BimModelRun & { replacedFiles: string[] }> {
  const db = getDb()
  const runId = randomUUID()
  return withTenant({ organizationId: input.organizationId }, () =>
    db.transaction(async (tx) => {
      const before = await tx
        .select({ id: bimModels.id, status: bimModels.status, ...FILE_COLUMNS })
        .from(bimModels)
        .where(and(eq(bimModels.documentId, input.documentId), eq(bimModels.organizationId, input.organizationId)))
        .for('update')
      const served = before.find((row) => row.status === 'ready' && row.sourceFileId !== null)
      if (served) {
        await tx.update(bimModels).set({ runId, newerVersion: 'reading' }).where(eq(bimModels.id, served.id))
        return { modelId: served.id, runId, replacedFiles: [] }
      }
      const rows = await tx
        .insert(bimModels)
        .values({
          organizationId: input.organizationId,
          projectId: input.projectId,
          documentId: input.documentId,
          status: 'extracting',
          runId,
        })
        .onConflictDoUpdate({
          target: bimModels.documentId,
          set: {
            status: 'extracting',
            runId,
            newerVersion: null,
            errorMessage: null,
            summary: null,
            schemaVersion: null,
            elementCount: 0,
            extractedAt: null,
            updatedAt: new Date(),
            ...NO_FILES,
            pictureDrawn: false,
          },
        })
        .returning({ id: bimModels.id })
      return { modelId: rows[0].id, runId, replacedFiles: fileIdsOf(before) }
    })
  )
}

export async function modelSourceFile(organizationId: string, modelId: string): Promise<string | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ sourceFileId: bimModels.sourceFileId })
      .from(bimModels)
      .where(and(eq(bimModels.id, modelId), eq(bimModels.organizationId, organizationId)))
      .limit(1)
  )
  return rows[0]?.sourceFileId ?? null
}

export async function failBimModel(run: BimModelRun, organizationId: string, errorMessage: string): Promise<boolean> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .update(bimModels)
      .set({
        status: sql`CASE WHEN ${bimModels.newerVersion} = 'reading' THEN ${bimModels.status} ELSE 'failed' END`,
        newerVersion: sql`CASE WHEN ${bimModels.newerVersion} = 'reading' THEN 'failed' END`,
        errorMessage: errorMessage.slice(0, 2000),
        updatedAt: new Date(),
      })
      .where(heldBy(run, organizationId, 'fail'))
      .returning({ id: bimModels.id })
  )
  return rows.length > 0
}

export async function completeBimModel(input: {
  run: BimModelRun
  organizationId: string
  summary: BimModelSummary
  elements: readonly BimElement[]
  bounds?: ReadonlyMap<number, ElementBounds> | null
  files: Omit<BimModelFiles, 'shapeFileId' | 'pictureFileId'>
}): Promise<{ replacedFiles: string[] } | null> {
  const db = getDb()
  const { modelId } = input.run
  return withTenant({ organizationId: input.organizationId }, () =>
    db.transaction(async (tx) => {
      const before = await tx.select(FILE_COLUMNS).from(bimModels).where(heldBy(input.run, input.organizationId, 'complete')).for('update')
      const held = await tx
        .update(bimModels)
        .set({
          status: 'ready',
          schemaVersion: input.summary.schema,
          summary: input.summary,
          elementCount: input.elements.length,
          ruleInputs: buildStoredRuleInputs(input.elements, input.summary.truncatedAt !== null),
          searchKeysIndexed: true,
          boundsRead: input.bounds != null,
          newerVersion: null,
          shapeFileId: null,
          pictureFileId: null,
          pictureDrawn: false,
          ...input.files,
          errorMessage: null,
          extractedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(heldBy(input.run, input.organizationId, 'complete'))
        .returning({ id: bimModels.id })
      if (held.length === 0) return null

      await tx.delete(bimElements).where(eq(bimElements.modelId, modelId))

      for (let offset = 0; offset < input.elements.length; offset += ELEMENT_INSERT_BATCH) {
        const batch = input.elements.slice(offset, offset + ELEMENT_INSERT_BATCH)
        await tx.insert(bimElements).values(
          batch.map((element) => ({
            modelId,
            globalId: element.globalId,
            expressId: element.expressId,
            ifcType: element.ifcType,
            name: element.name,
            predefinedType: element.predefinedType,
            objectType: element.objectType,
            tag: element.tag,
            typeName: element.typeName,
            storeyGlobalId: element.storeyGlobalId,
            storeyName: element.storeyName,
            containerKind: element.containerKind,
            containerName: element.containerName,
            materials: element.materials,
            searchKeys: buildSearchKeys(element),
            classifications: element.classifications,
            properties: element.properties,
            quantities: element.quantities,
            bounds: input.bounds?.get(element.expressId) ?? null,
          }))
        )
      }
      return { replacedFiles: fileIdsOf(before) }
    })
  )
}

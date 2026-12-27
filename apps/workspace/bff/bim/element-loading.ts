import 'server-only'
import { and, asc, eq, lt, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { bimElements, type BimElementRow } from '@/lib/db/schema/bim'
import type { BimElement } from './types'
import { elementScope } from './element-queries'

/** Both models up to the same GlobalId, so an element of one that the other lacks is new or gone, never merely cut off. */
export async function loadBimElementsForComparison(
  models: { base: string; revision: string },
  organizationId: string,
  limit: number
): Promise<{ base: BimElement[]; revision: BimElement[]; truncated: boolean }> {
  const db = getDb()
  const bounded = Math.max(1, Math.trunc(limit))
  return withTenant({ organizationId }, async () => {
    const firstBeyondLimit = (modelId: string) =>
      db
        .select({ globalId: bimElements.globalId })
        .from(bimElements)
        .where(elementScope(modelId, organizationId))
        .orderBy(asc(bimElements.globalId))
        .limit(1)
        .offset(bounded)
    const cuts = await db.execute<{ cut: string | null }>(
      sql`SELECT least((${firstBeyondLimit(models.base)}), (${firstBeyondLimit(models.revision)})) AS cut`
    )
    const cut = Array.from(cuts)[0]?.cut ?? null
    const elementsOf = async (modelId: string) => {
      const rows = await db
        .select()
        .from(bimElements)
        .where(and(elementScope(modelId, organizationId), cut === null ? undefined : lt(bimElements.globalId, cut)))
        .orderBy(asc(bimElements.globalId))
      return rows.map(toBimElement)
    }
    const [base, revision] = await Promise.all([elementsOf(models.base), elementsOf(models.revision)])
    return { base, revision, truncated: cut !== null }
  })
}

function toBimElement(row: BimElementRow): BimElement {
  return {
    globalId: row.globalId,
    expressId: row.expressId,
    ifcType: row.ifcType,
    name: row.name,
    description: null,
    predefinedType: row.predefinedType,
    objectType: row.objectType,
    tag: row.tag,
    typeName: row.typeName,
    containerKind: (row.containerKind as BimElement['containerKind']) ?? null,
    containerGlobalId: null,
    containerName: row.containerName,
    storeyGlobalId: row.storeyGlobalId,
    storeyName: row.storeyName,
    materials: row.materials,
    classifications: row.classifications,
    properties: row.properties,
    quantities: row.quantities,
  }
}

export async function loadBimElementsForSchedule(
  modelId: string,
  organizationId: string,
  where?: ReturnType<typeof and>,
  limit = 50_000
): Promise<{ elements: BimElement[]; truncated: boolean }> {
  const db = getDb()
  const bounded = Math.max(1, Math.trunc(limit))
  const rows = await withTenant({ organizationId }, () =>
    db
      .select()
      .from(bimElements)
      .where(and(elementScope(modelId, organizationId), where))
      .orderBy(asc(bimElements.expressId))
      .limit(bounded + 1)
  )
  return {
    elements: rows.slice(0, bounded).map(toBimElement),
    truncated: rows.length > bounded,
  }
}

export function loadBimRooms(modelId: string, organizationId: string) {
  return loadBimElementsForSchedule(modelId, organizationId, eq(bimElements.ifcType, 'IfcSpace'))
}

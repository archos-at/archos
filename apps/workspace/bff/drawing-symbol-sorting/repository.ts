import 'server-only'
import { and, asc, eq, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { drawingSymbolGroupKinds, drawingSymbolGroups, drawingSymbolKinds } from '@/lib/db/schema/drawing-symbol-sorting'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import type { SymbolGroup, SymbolKind, SymbolSorting } from './wire'

export interface SortedPage {
  organizationId: string
  documentId: string
  versionId: string
  page: number
}

const SHARE_ROWS_PER_INSERT = 5000

export async function findSortableVersion(
  organizationId: string,
  documentId: string,
  versionId: string,
  reader: DocumentReader
): Promise<{ collectionName: string } | null> {
  const db = getDb()
  const [found] = await withTenant({ organizationId }, () =>
    db
      .select({ collectionName: documents.collectionName })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(
        and(
          eq(documentVersions.organizationId, organizationId),
          eq(documentVersions.id, versionId),
          eq(documents.organizationId, organizationId),
          eq(documents.id, documentId),
          documentVisibleTo(reader)
        )
      )
      .limit(1)
  )
  return found ?? null
}

export async function replaceSymbolSorting(target: SortedPage, sorting: SymbolSorting): Promise<void> {
  const { organizationId, documentId, versionId, page } = target
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`drawing_symbol_sorting:${organizationId}:${versionId}:${page}`}, 0))`
      )
      const ofPage = <T extends typeof drawingSymbolKinds | typeof drawingSymbolGroups>(table: T) =>
        and(eq(table.organizationId, organizationId), eq(table.versionId, versionId), eq(table.page, page))
      await tx.delete(drawingSymbolGroups).where(ofPage(drawingSymbolGroups))
      await tx.delete(drawingSymbolKinds).where(ofPage(drawingSymbolKinds))
      const placed = { organizationId, documentId, versionId, page }
      const kinds =
        sorting.kinds.length === 0
          ? []
          : await tx
              .insert(drawingSymbolKinds)
              .values(sorting.kinds.map((kind, position) => ({ ...placed, position, ...kind })))
              .returning({ id: drawingSymbolKinds.id, name: drawingSymbolKinds.name })
      const groups =
        sorting.groups.length === 0
          ? []
          : await tx
              .insert(drawingSymbolGroups)
              .values(
                sorting.groups.map((group, position) => ({
                  ...placed,
                  position,
                  fingerprint: group.fingerprint,
                  nothingShare: group.nothing,
                }))
              )
              .returning({ id: drawingSymbolGroups.id, fingerprint: drawingSymbolGroups.fingerprint })
      const kindIds = new Map(kinds.map((kind) => [kind.name, kind.id]))
      const groupIds = new Map(groups.map((group) => [group.fingerprint, group.id]))
      const shares = sorting.groups.flatMap((group) =>
        Object.entries(group.shares).map(([name, share]) => ({
          groupId: groupIds.get(group.fingerprint)!,
          kindId: kindIds.get(name)!,
          organizationId,
          share,
        }))
      )
      for (let start = 0; start < shares.length; start += SHARE_ROWS_PER_INSERT) {
        await tx.insert(drawingSymbolGroupKinds).values(shares.slice(start, start + SHARE_ROWS_PER_INSERT))
      }
    })
  )
}

export async function readSymbolSorting(target: SortedPage, reader: DocumentReader): Promise<SymbolSorting | null> {
  const { organizationId, documentId, versionId, page } = target
  const db = getDb()
  return withTenant({ organizationId }, async () => {
    const kinds = await db
      .select({ name: drawingSymbolKinds.name, looks: drawingSymbolKinds.looks, role: drawingSymbolKinds.role })
      .from(drawingSymbolKinds)
      .innerJoin(documents, eq(documents.id, drawingSymbolKinds.documentId))
      .where(
        and(
          eq(drawingSymbolKinds.organizationId, organizationId),
          eq(drawingSymbolKinds.versionId, versionId),
          eq(drawingSymbolKinds.page, page),
          eq(documents.organizationId, organizationId),
          eq(documents.id, documentId),
          documentVisibleTo(reader)
        )
      )
      .orderBy(asc(drawingSymbolKinds.position))
    const groups = await db
      .select({ id: drawingSymbolGroups.id, fingerprint: drawingSymbolGroups.fingerprint, nothing: drawingSymbolGroups.nothingShare })
      .from(drawingSymbolGroups)
      .innerJoin(documents, eq(documents.id, drawingSymbolGroups.documentId))
      .where(
        and(
          eq(drawingSymbolGroups.organizationId, organizationId),
          eq(drawingSymbolGroups.versionId, versionId),
          eq(drawingSymbolGroups.page, page),
          eq(documents.organizationId, organizationId),
          eq(documents.id, documentId),
          documentVisibleTo(reader)
        )
      )
      .orderBy(asc(drawingSymbolGroups.position))
    if (kinds.length === 0 && groups.length === 0) return null
    const shares = await db
      .select({ groupId: drawingSymbolGroupKinds.groupId, name: drawingSymbolKinds.name, share: drawingSymbolGroupKinds.share })
      .from(drawingSymbolGroupKinds)
      .innerJoin(drawingSymbolKinds, eq(drawingSymbolKinds.id, drawingSymbolGroupKinds.kindId))
      .innerJoin(documents, eq(documents.id, drawingSymbolKinds.documentId))
      .where(
        and(
          eq(drawingSymbolGroupKinds.organizationId, organizationId),
          eq(drawingSymbolKinds.organizationId, organizationId),
          eq(drawingSymbolKinds.versionId, versionId),
          eq(drawingSymbolKinds.page, page),
          eq(documents.organizationId, organizationId),
          eq(documents.id, documentId),
          documentVisibleTo(reader)
        )
      )
      .orderBy(asc(drawingSymbolKinds.position))
    const sharesOf = new Map<string, Record<string, number>>()
    for (const row of shares) {
      const of = sharesOf.get(row.groupId) ?? {}
      of[row.name] = row.share
      sharesOf.set(row.groupId, of)
    }
    return {
      kinds: kinds satisfies SymbolKind[],
      groups: groups.map(
        (group): SymbolGroup => ({ fingerprint: group.fingerprint, nothing: group.nothing, shares: sharesOf.get(group.id) ?? {} })
      ),
    }
  })
}

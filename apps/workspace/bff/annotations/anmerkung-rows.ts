import { and, eq, ne, notInArray, sql } from 'drizzle-orm'
import type { DbTransaction } from '@/lib/db/executor'
import { annotationNumberFloors, floorOf } from '@/lib/db/schema/annotation-number-floors'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { MEASURE_SHAPES } from './measure-shapes'
import { isChangeItem, MAX_ANNOTATIONS_PER_DOCUMENT, type AnnotationView } from './types'

/** The rows an Anmerkungen list shows and counts: neither a measurement nor a change a comparison wrote. */
export const anmerkungRows = () =>
  and(ne(documentAnnotations.kind, 'change'), notInArray(documentAnnotations.shape, [...MEASURE_SHAPES]))

export const CHANGE_NUMBERS_FROM = 1_000_000

/** The highest Anmerkung number a document gave, or keeps as its floor: numbers below it are never given again. */
export const highestAnmerkungNumber = (documentId: string) =>
  sql<number | string | null>`greatest(max(${documentAnnotations.number}) filter (where ${documentAnnotations.number} < ${CHANGE_NUMBERS_FROM}), (${floorOf([documentId])}))`

const ofDocument = (organizationId: string, documentId: string) =>
  and(eq(documentAnnotations.organizationId, organizationId), eq(documentAnnotations.documentId, documentId))

type Numbered = Pick<AnnotationView, 'kind'>

export async function nextNumbers(
  tx: DbTransaction,
  organizationId: string,
  documentId: string,
  marks: readonly Numbered[]
): Promise<((mark: Numbered) => number) | 'limit'> {
  const [current] = await tx
    .select({
      anmerkung: highestAnmerkungNumber(documentId),
      change: sql<number | string | null>`max(${documentAnnotations.number}) filter (where ${documentAnnotations.number} >= ${CHANGE_NUMBERS_FROM})`,
      anmerkungen: sql<number | string>`count(*) filter (where ${documentAnnotations.kind} <> 'change')`,
      changes: sql<number | string>`count(*) filter (where ${documentAnnotations.kind} = 'change')`,
    })
    .from(documentAnnotations)
    .where(ofDocument(organizationId, documentId))
  const changes = marks.filter(isChangeItem).length
  const anmerkungen = marks.length - changes
  if (
    Number(current?.anmerkungen ?? 0) + anmerkungen > MAX_ANNOTATIONS_PER_DOCUMENT ||
    Number(current?.changes ?? 0) + changes > MAX_ANNOTATIONS_PER_DOCUMENT
  ) {
    return 'limit'
  }
  const given = {
    anmerkung: Number(current?.anmerkung ?? 0),
    change: Math.max(Number(current?.change ?? 0), CHANGE_NUMBERS_FROM),
  }
  return (mark) => (isChangeItem(mark) ? ++given.change : ++given.anmerkung)
}

export async function raiseNumberFloor(tx: DbTransaction, organizationId: string, documentId: string, floor: number): Promise<void> {
  if (floor <= 0) return
  await tx
    .insert(annotationNumberFloors)
    .values({ documentId, organizationId, floor })
    .onConflictDoUpdate({
      target: annotationNumberFloors.documentId,
      set: { floor: sql`greatest(${annotationNumberFloors.floor}, excluded.floor)`, updatedAt: new Date() },
    })
}

export async function keepNumbersAbove(tx: DbTransaction, organizationId: string, from: string, to: string): Promise<void> {
  const [numbers] = await tx
    .select({ highest: highestAnmerkungNumber(from) })
    .from(documentAnnotations)
    .where(ofDocument(organizationId, from))
  await raiseNumberFloor(tx, organizationId, to, Number(numbers?.highest ?? 0))
}

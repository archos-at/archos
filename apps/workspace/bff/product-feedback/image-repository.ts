import 'server-only'
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { productFeedbackImages, type ProductFeedbackImage } from '@/lib/db/schema/product-feedback'

export async function insertFeedbackImage(values: typeof productFeedbackImages.$inferInsert): Promise<ProductFeedbackImage> {
  const db = getDb()
  const [row] = await db.insert(productFeedbackImages).values(values).returning()
  return row
}

export async function getOrganizationFeedbackImage(organizationId: string, id: string): Promise<ProductFeedbackImage | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(productFeedbackImages)
    .where(and(eq(productFeedbackImages.id, id), eq(productFeedbackImages.organizationId, organizationId)))
    .limit(1)
  return row ?? null
}

export async function getFeedbackImage(id: string): Promise<ProductFeedbackImage | null> {
  const db = getDb()
  const [row] = await db.select().from(productFeedbackImages).where(eq(productFeedbackImages.id, id)).limit(1)
  return row ?? null
}

export async function countAttachableImages(
  organizationId: string,
  userId: string,
  ids: readonly string[],
  reportId: string | null
): Promise<number> {
  if (ids.length === 0) return 0
  const db = getDb()
  const rows = await db
    .select({ id: productFeedbackImages.id })
    .from(productFeedbackImages)
    .where(
      and(
        inArray(productFeedbackImages.id, [...ids]),
        eq(productFeedbackImages.organizationId, organizationId),
        eq(productFeedbackImages.userId, userId),
        reportId ? or(isNull(productFeedbackImages.reportId), eq(productFeedbackImages.reportId, reportId)) : isNull(productFeedbackImages.reportId)
      )
    )
  return rows.length
}

export async function attachImagesToReport(
  organizationId: string,
  userId: string,
  ids: readonly string[],
  reportId: string
): Promise<void> {
  if (ids.length === 0) return
  const db = getDb()
  await db
    .update(productFeedbackImages)
    .set({ reportId })
    .where(
      and(
        inArray(productFeedbackImages.id, [...ids]),
        eq(productFeedbackImages.organizationId, organizationId),
        eq(productFeedbackImages.userId, userId),
        isNull(productFeedbackImages.reportId)
      )
    )
}

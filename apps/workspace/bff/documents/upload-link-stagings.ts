import 'server-only'
import { and, asc, eq, gt, isNotNull, isNull, lt } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { uploadLinkStagings, type NewUploadLinkStaging, type UploadLinkStaging } from '@/lib/db/schema/upload-link-stagings'

export type PutClaim = 'claimed' | 'used' | 'unknown'

export async function recordUploadLink(values: NewUploadLinkStaging): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId: values.organizationId }, () => db.insert(uploadLinkStagings).values(values))
}

export async function claimUploadLinkPut(organizationId: string, fileId: string, now: Date = new Date()): Promise<PutClaim> {
  const db = getDb()
  return withTenant({ organizationId }, async () => {
    const claimed = await db
      .update(uploadLinkStagings)
      .set({ stagedAt: now })
      .where(
        and(
          eq(uploadLinkStagings.fileId, fileId),
          eq(uploadLinkStagings.organizationId, organizationId),
          isNull(uploadLinkStagings.stagedAt),
          gt(uploadLinkStagings.expiresAt, now),
        ),
      )
      .returning({ fileId: uploadLinkStagings.fileId })
    if (claimed.length > 0) return 'claimed'
    const [known] = await db
      .select({ fileId: uploadLinkStagings.fileId })
      .from(uploadLinkStagings)
      .where(and(eq(uploadLinkStagings.fileId, fileId), eq(uploadLinkStagings.organizationId, organizationId)))
      .limit(1)
    return known ? 'used' : 'unknown'
  })
}

export async function releaseUploadLinkPut(organizationId: string, fileId: string): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .update(uploadLinkStagings)
      .set({ stagedAt: null })
      .where(
        and(
          eq(uploadLinkStagings.fileId, fileId),
          eq(uploadLinkStagings.organizationId, organizationId),
          isNull(uploadLinkStagings.filedAt),
        ),
      ),
  )
}

export async function claimUploadLinkFiling(
  organizationId: string,
  userId: string,
  fileId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const db = getDb()
  const claimed = await withTenant({ organizationId }, () =>
    db
      .update(uploadLinkStagings)
      .set({ filedAt: now })
      .where(
        and(
          eq(uploadLinkStagings.fileId, fileId),
          eq(uploadLinkStagings.organizationId, organizationId),
          eq(uploadLinkStagings.userId, userId),
          isNotNull(uploadLinkStagings.stagedAt),
          isNull(uploadLinkStagings.filedAt),
        ),
      )
      .returning({ fileId: uploadLinkStagings.fileId }),
  )
  return claimed.length > 0
}

export async function releaseUploadLinkFiling(organizationId: string, fileId: string): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .update(uploadLinkStagings)
      .set({ filedAt: null })
      .where(and(eq(uploadLinkStagings.fileId, fileId), eq(uploadLinkStagings.organizationId, organizationId))),
  )
}

export async function listUploadLinksExpiredBefore(cutoff: Date, limit: number): Promise<UploadLinkStaging[]> {
  const db = getDb()
  const rows = await db
    .select()
    .from(uploadLinkStagings)
    .where(lt(uploadLinkStagings.expiresAt, cutoff))
    .orderBy(asc(uploadLinkStagings.expiresAt))
    .limit(limit)
  return rows.map((row) => ({
    ...row,
    expiresAt: new Date(row.expiresAt),
    stagedAt: row.stagedAt ? new Date(row.stagedAt) : null,
    filedAt: row.filedAt ? new Date(row.filedAt) : null,
    createdAt: new Date(row.createdAt),
  }))
}

export async function deleteUploadLink(organizationId: string, fileId: string): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .delete(uploadLinkStagings)
      .where(and(eq(uploadLinkStagings.fileId, fileId), eq(uploadLinkStagings.organizationId, organizationId))),
  )
}

export async function isLiveUploadLink(organizationId: string, userId: string, fileId: string, now: Date = new Date()): Promise<boolean> {
  const db = getDb()
  const [live] = await withTenant({ organizationId }, () =>
    db
      .select({ fileId: uploadLinkStagings.fileId })
      .from(uploadLinkStagings)
      .where(
        and(
          eq(uploadLinkStagings.fileId, fileId),
          eq(uploadLinkStagings.organizationId, organizationId),
          eq(uploadLinkStagings.userId, userId),
          isNotNull(uploadLinkStagings.stagedAt),
          gt(uploadLinkStagings.expiresAt, now),
        ),
      )
      .limit(1),
  )
  return live !== undefined
}

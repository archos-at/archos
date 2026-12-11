import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { DbTransaction } from '@/lib/db/executor'
import { documents } from '@/lib/db/schema/documents'

export class VersionMovedError extends Error {}

export async function requireStillCurrent(
  tx: DbTransaction,
  { organizationId, documentId, checkedVersionId }: { organizationId: string; documentId: string; checkedVersionId: string | null }
): Promise<void> {
  const [doc] = await tx
    .select({ current: documents.publishedVersionId })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId)))
    .for('share')
  if ((doc?.current ?? null) !== checkedVersionId) throw new VersionMovedError()
}

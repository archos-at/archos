import 'server-only'
import { and, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { annotationPhotos } from '@/lib/db/schema/annotation-photos'
import { annotationViewpoints } from '@/lib/db/schema/annotation-viewpoints'
import { bimModels } from '@/lib/db/schema/bim'
import { withTenant } from '@/lib/db/tenant-context'

/** Read before the document's row goes, which takes these rows with it; hand the answer to `forgetBlobs` after. */
export async function blobsKeptWithDocument(organizationId: string, documentId: string): Promise<string[]> {
  const db = getDb()
  const held = await withTenant({ organizationId }, async () => {
    const photos = await db
      .select({ a: annotationPhotos.fileId, b: annotationPhotos.thumbnailFileId })
      .from(annotationPhotos)
      .where(and(eq(annotationPhotos.organizationId, organizationId), eq(annotationPhotos.documentId, documentId)))
    const views = await db
      .select({ a: annotationViewpoints.snapshotFileId })
      .from(annotationViewpoints)
      .where(and(eq(annotationViewpoints.organizationId, organizationId), eq(annotationViewpoints.documentId, documentId)))
    const models = await db
      .select({ a: bimModels.indexFileId, b: bimModels.sourceFileId, c: bimModels.digestFileId })
      .from(bimModels)
      .where(and(eq(bimModels.organizationId, organizationId), eq(bimModels.documentId, documentId)))
    return [...photos, ...views, ...models].flatMap((row) => Object.values(row))
  })
  return held.filter((id): id is string => typeof id === 'string')
}

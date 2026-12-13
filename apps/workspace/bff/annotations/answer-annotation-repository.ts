import 'server-only'
import { and, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { isUniqueViolation } from '@/lib/db/errors'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { withTenant } from '@/lib/db/tenant-context'

export class AnswerAlreadySetError extends Error {}

export const answerSetOnce = (error: unknown): never => {
  if (isUniqueViolation(error, 'uniq_document_annotations_answer_message')) throw new AnswerAlreadySetError()
  throw error
}

export async function findAnswerAnnotation(
  organizationId: string,
  documentId: string,
  answerMessageId: string
): Promise<{ id: string; number: number } | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select({ id: documentAnnotations.id, number: documentAnnotations.number })
      .from(documentAnnotations)
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.documentId, documentId),
          eq(documentAnnotations.answerMessageId, answerMessageId)
        )
      )
      .limit(1)
  )
  return row ?? null
}

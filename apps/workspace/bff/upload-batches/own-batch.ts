import 'server-only'
import { randomUUID } from 'node:crypto'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { UploadBatchEffects } from '@/lib/db/schema/upload-batches'
import { forgetEmptyUploadBatch, sealUploadBatch } from './repository'
import { openUploadBatch } from './service'

/** A file a program sends for a person is their upload, named in the project's history; one that changed nothing or never arrived is not. */
export async function uploadInBatchOfItsOwn<Filed extends { unchanged?: true }>(
  session: AuthorizedSession,
  projectId: string,
  effects: UploadBatchEffects,
  upload: (uploadBatchId: string) => Promise<Filed>
): Promise<Filed> {
  const id = randomUUID()
  await openUploadBatch(session, { id, scope: 'project', projectId, conversationId: null, expectedCount: 1, excluded: [], effects })
  const forget = () =>
    forgetEmptyUploadBatch(session.organizationId, id, session.userId).catch((error: unknown) =>
      console.warn(`[upload-batches] the empty batch ${id} stayed; the upload sweep seals it:`, error)
    )
  let filed: Filed
  try {
    filed = await upload(id)
  } catch (error) {
    await forget()
    throw error
  }
  if (filed.unchanged) {
    await forget()
    return filed
  }
  await sealUploadBatch(session.organizationId, id, session.userId, { unchanged: 0, failed: 0, expected: 1 }, new Date())
  const { settleUploadBatches } = await import('./settle')
  await settleUploadBatches(session.organizationId, [id])
  return filed
}

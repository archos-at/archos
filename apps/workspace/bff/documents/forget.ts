import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { withTenant } from '@/lib/db/tenant-context'
import { files } from '@/lib/files/client'
import { blobsKeptWithDocument } from '@/lib/files/kept-with-document'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, type ForgetDocumentPayload, type JobAttempt } from '@/lib/jobs-queue/types'
import { keepWordsForProject, wasOpenToProject } from '@/lib/project-decisions/deleted-documents'
import { declareOrLeaveToReconcile } from './declare-changed'
import { listFileIdsOnlyOf } from './forget-repository'
import { releaseSupersededBy } from './repository/person-facts'

export type DeleteDocumentRow = (executor: DbExecutor) => Promise<number>

export async function eraseDocument(documentId: string, organizationId: string, deleteRow: DeleteDocumentRow): Promise<void> {
  const openToProject = await wasOpenToProject(organizationId, documentId)
  await withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const fileIds = await listFileIdsOnlyOf(documentId, organizationId, tx)
      const blobs = await blobsKeptWithDocument(organizationId, documentId, tx)
      if (openToProject) await keepWordsForProject(organizationId, documentId, tx)
      if ((await deleteRow(tx)) === 0) throw new NotFoundError()
      const payload: ForgetDocumentPayload = { documentId, fileIds: [...new Set([...fileIds, ...blobs])] }
      await enqueueJob({ kind: 'forget_document', organizationId, payload, priority: BFF_JOB_PRIORITY.interactive }, tx)
    }),
  )
  await releaseReplacedRevisions(documentId, organizationId)
}

export async function runForgetDocument(organizationId: string, payload: ForgetDocumentPayload, attempt: JobAttempt): Promise<void> {
  try {
    await files.forgetDocument(organizationId, payload.documentId)
    for (const fileId of payload.fileIds) await files.forgetFile(organizationId, fileId)
  } catch (error) {
    if (attempt.last) {
      console.error(
        `[documents] the files of deleted document ${payload.documentId} stay stored, unnamed, after the last attempt:`,
        payload.fileIds.join(', '),
        String(error).slice(0, 200),
      )
    }
    throw error
  }
}

async function releaseReplacedRevisions(documentId: string, organizationId: string): Promise<void> {
  const released = await releaseSupersededBy(organizationId, documentId).catch((error: unknown) => {
    console.warn('[documents] the revisions this document replaced were not released:', documentId, String(error).slice(0, 200))
    return []
  })
  if (released.length > 0) await declareOrLeaveToReconcile(organizationId, released, 'released revisions')
}

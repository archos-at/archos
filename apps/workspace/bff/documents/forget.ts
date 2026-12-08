import 'server-only'
import { UpstreamError } from '@/lib/api/errors'
import { files } from '@/lib/files/client'
import { declareOrLeaveToReconcile } from './declare-changed'
import { listFileIdsOnlyOf } from './forget-repository'
import { releaseSupersededBy } from './repository/person-facts'

export async function forgetDocumentOrKeepRow(documentId: string, organizationId: string): Promise<void> {
  try {
    const fileIds = await listFileIdsOnlyOf(documentId, organizationId)
    await files.forgetDocument(organizationId, documentId)
    for (const fileId of fileIds) await files.forgetFile(organizationId, fileId)
  } catch (error) {
    console.error('[documents] delete aborted, row retained for retry:', documentId, String(error).slice(0, 200))
    throw new UpstreamError('Deleting the document failed; nothing was removed. Please try again.')
  }
  await releaseFassungen(documentId, organizationId)
}

async function releaseFassungen(documentId: string, organizationId: string): Promise<void> {
  const released = await releaseSupersededBy(organizationId, documentId).catch((error: unknown) => {
    console.warn('[documents] the Fassungen this document replaced were not released:', documentId, String(error).slice(0, 200))
    return []
  })
  if (released.length > 0) await declareOrLeaveToReconcile(organizationId, released, 'released Fassungen')
}

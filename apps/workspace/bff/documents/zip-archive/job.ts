import 'server-only'
import { isApiError } from '@/lib/api/errors'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { documentsZipPayloadSchema, type DocumentsZipPayload, type JobSliceResult } from '@/lib/jobs-queue/types'
import { planZip, ZipRefusedError } from './plan'
import {
  abortZipUpload,
  beginZipUpload,
  completeZipUpload,
  deleteZipObject,
  putZipPart,
  zipEntryOf,
  zipObjectFor,
  type ZipObject,
  type ZipPart,
} from './storage'
import { ZipStream, ZipTooLargeError } from './writer'
import { ZIP_KEPT_SECONDS, ZIP_MAX_BYTES, type ZipRefusal } from './zip-request'

const ARCHIVE_OVERHEAD_BYTES = 64 * 1024 * 1024

async function writeArchive(
  session: AuthorizedSession,
  payload: DocumentsZipPayload,
  object: ZipObject,
  signal?: AbortSignal
): Promise<{ filename: string; files: number }> {
  const plan = await planZip(session, payload.request)
  const uploadId = await beginZipUpload(object)
  const parts: ZipPart[] = []
  try {
    const stream = new ZipStream(
      { putPart: async (partNumber, body) => void parts.push(await putZipPart(object, uploadId, partNumber, body)) },
      ZIP_MAX_BYTES + ARCHIVE_OVERHEAD_BYTES
    )
    for (const directory of plan.directories) stream.addDirectory(directory)
    let files = 0
    for (const entry of plan.entries) {
      const body = await zipEntryOf(session, entry.documentId).catch((error: unknown) => {
        if (isApiError(error) && error.status === 404) return null
        throw error
      })
      if (!body) continue
      await stream.addFile(entry.path, body, signal)
      files += 1
    }
    await stream.finish()
    await completeZipUpload(object, uploadId, parts)
    return { filename: plan.name, files }
  } catch (error) {
    await abortZipUpload(object, uploadId)
    throw error
  }
}

function refusalOf(error: unknown): ZipRefusal | null {
  if (error instanceof ZipRefusedError) return error.reason
  if (error instanceof ZipTooLargeError) return 'too-large'
  return null
}

const expiry = (): Date => new Date(Date.now() + ZIP_KEPT_SECONDS * 1000)

export async function runDocumentsZipJob(job: {
  organizationId: string
  payload: unknown
  signal?: AbortSignal
}): Promise<JobSliceResult<DocumentsZipPayload>> {
  const payload = documentsZipPayloadSchema.parse(job.payload)
  if (payload.phase !== 'build') {
    if (payload.bucket && payload.key) await deleteZipObject({ bucket: payload.bucket, key: payload.key })
    return { done: true, payload }
  }
  const { userId, email } = payload.requester
  const session = await resolvePinnedRequesterSession({ userId, email, organizationId: job.organizationId })
  if (!session) {
    console.warn(`[zip-download] ${userId} is no longer a member of ${job.organizationId}; ending the ZIP they asked for`)
    return { done: true, payload }
  }
  const object = await zipObjectFor(job.organizationId, payload.zipId)
  const until = expiry()
  try {
    const { filename, files } = await writeArchive(session, payload, object, job.signal)
    return {
      done: false,
      notBefore: until,
      payload: { ...payload, phase: 'ready', filename, files, ...object, expiresAt: until.toISOString() },
    }
  } catch (error) {
    const reason = refusalOf(error)
    if (!reason) throw error
    return { done: false, notBefore: until, payload: { ...payload, phase: 'failed', reason, expiresAt: until.toISOString() } }
  }
}

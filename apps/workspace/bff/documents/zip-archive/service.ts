import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getDb } from '@/lib/db'
import { bffJobQueue } from '@/lib/db/schema/bff-job-queue'
import { withTenant } from '@/lib/db/tenant-context'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY, documentsZipPayloadSchema, requesterOf, type DocumentsZipPayload } from '@/lib/jobs-queue/types'
import { planZip } from './plan'
import { zipDownloadUrl } from './storage'
import type { ZipDownloadState, ZipRequest, ZipStarted } from './zip-request'

export const DOCUMENTS_ZIP_JOB = 'documents_zip'

export async function startZipDownload(session: AuthorizedSession, request: ZipRequest): Promise<ZipStarted> {
  const plan = await planZip(session, request)
  const zipId = randomUUID()
  const payload: DocumentsZipPayload = {
    zipId,
    request,
    requester: requesterOf(session),
    phase: 'build',
    filename: null,
    bucket: null,
    key: null,
    files: 0,
    expiresAt: null,
    reason: null,
  }
  await enqueueJob({
    kind: DOCUMENTS_ZIP_JOB,
    organizationId: session.organizationId,
    payload: { ...payload },
    priority: BFF_JOB_PRIORITY.interactive,
    jobId: zipId,
  })
  return { jobId: zipId, files: plan.entries.length, bytes: plan.bytes }
}

export async function readZipDownload(session: AuthorizedSession, jobId: string): Promise<ZipDownloadState> {
  const { organizationId } = session
  if (!z.guid().safeParse(jobId).success) throw new NotFoundError('This ZIP is no longer available')
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ status: bffJobQueue.status, payload: bffJobQueue.payload })
      .from(bffJobQueue)
      .where(and(eq(bffJobQueue.jobId, jobId), eq(bffJobQueue.kind, DOCUMENTS_ZIP_JOB), eq(bffJobQueue.lane, organizationId)))
      .limit(1)
  )
  if (!row) throw new NotFoundError('This ZIP is no longer available')
  if (row.status === 'dead') return { state: 'failed', reason: null }
  const parsed = documentsZipPayloadSchema.safeParse(row.payload)
  if (!parsed.success || parsed.data.requester.userId !== session.userId) throw new NotFoundError('This ZIP is no longer available')
  const payload = parsed.data
  if (payload.phase === 'failed') return { state: 'failed', reason: payload.reason }
  if (payload.phase === 'build') return { state: 'preparing' }
  const secondsLeft = payload.expiresAt ? (new Date(payload.expiresAt).getTime() - Date.now()) / 1000 : 0
  if (!payload.bucket || !payload.key || !payload.filename || secondsLeft <= 0) {
    throw new NotFoundError('This ZIP is no longer available')
  }
  const downloadUrl = await zipDownloadUrl({ bucket: payload.bucket, key: payload.key }, payload.filename, secondsLeft)
  return { state: 'ready', downloadUrl, filename: payload.filename, files: payload.files }
}

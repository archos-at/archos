/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const rows: { status: string; payload: unknown }[] = []

vi.mock('@/lib/db', () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => rows }) }) }),
  }),
}))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, run: () => unknown) => run() }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn(async () => ({ jobId: 'ignored' })) }))
vi.mock('./plan', () => ({
  planZip: vi.fn(async () => ({ name: 'Pläne.zip', bytes: 30, directories: [], entries: [{ documentId: 'a', path: 'a.pdf', size: 30 }] })),
}))
vi.mock('./storage', () => ({ zipDownloadUrl: vi.fn(async () => 'https://storage.test/signed') }))

import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import type { DocumentsZipPayload } from '@/lib/jobs-queue/types'
import { readZipDownload, startZipDownload } from './service'
import { zipDownloadUrl } from './storage'

const session = {
  userId: 'user-1',
  email: 'lena@example.test',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
} as unknown as AuthorizedSession

const JOB = '2b1f7c1e-6d1a-4c55-9b0e-8f7a2a1c3d4e'

const stored = (over: Partial<DocumentsZipPayload>): DocumentsZipPayload => ({
  zipId: JOB,
  request: { scope: 'personal', folderId: '7c0e2a4b-1f3d-4e5a-8b6c-9d0e1f2a3b4c' },
  requester: { userId: 'user-1', email: 'lena@example.test', organizationMembershipId: 'om-1', role: 'member', permissions: [] },
  phase: 'build',
  filename: null,
  bucket: null,
  key: null,
  files: 0,
  expiresAt: null,
  reason: null,
  ...over,
})

describe('startZipDownload', () => {
  it('plans before it enqueues, and enqueues the job under its own id as the caller', async () => {
    const started = await startZipDownload(session, { scope: 'personal', folderId: '7c0e2a4b-1f3d-4e5a-8b6c-9d0e1f2a3b4c' })
    const job = vi.mocked(enqueueJob).mock.calls[0][0]
    expect(job).toMatchObject({ kind: 'documents_zip', organizationId: 'org-1', jobId: started.jobId })
    expect(job.payload).toMatchObject({ zipId: started.jobId, phase: 'build', requester: { userId: 'user-1' } })
    expect(started).toMatchObject({ files: 1, bytes: 30 })
  })
})

describe('readZipDownload', () => {
  beforeEach(() => {
    rows.length = 0
    vi.clearAllMocks()
  })

  it('says preparing while the job builds', async () => {
    rows.push({ status: 'claimed', payload: stored({}) })
    expect(await readZipDownload(session, JOB)).toEqual({ state: 'preparing' })
  })

  it('signs a link only once the archive is ready', async () => {
    const expiresAt = new Date(Date.now() + 1_800_000).toISOString()
    rows.push({ status: 'queued', payload: stored({ phase: 'ready', bucket: 'b', key: 'k', filename: 'Pläne.zip', files: 4, expiresAt }) })
    expect(await readZipDownload(session, JOB)).toEqual({ state: 'ready', downloadUrl: 'https://storage.test/signed', filename: 'Pläne.zip', files: 4 })
    expect(zipDownloadUrl).toHaveBeenCalledWith({ bucket: 'b', key: 'k' }, 'Pläne.zip', expect.any(Number))
  })

  it('names the reason a request failed, and a dead job as failed', async () => {
    rows.push({ status: 'queued', payload: stored({ phase: 'failed', reason: 'too-many-files' }) })
    expect(await readZipDownload(session, JOB)).toEqual({ state: 'failed', reason: 'too-many-files' })
    rows[0] = { status: 'dead', payload: { projectId: null } }
    expect(await readZipDownload(session, JOB)).toEqual({ state: 'failed', reason: null })
  })

  it('hides another member’s ZIP, an expired one and an unknown id', async () => {
    rows.push({ status: 'queued', payload: stored({ requester: { ...stored({}).requester, userId: 'user-2' } }) })
    await expect(readZipDownload(session, JOB)).rejects.toMatchObject({ status: 404 })
    rows[0] = { status: 'queued', payload: stored({ phase: 'ready', bucket: 'b', key: 'k', filename: 'x.zip', expiresAt: new Date(Date.now() - 1).toISOString() }) }
    await expect(readZipDownload(session, JOB)).rejects.toMatchObject({ status: 404 })
    await expect(readZipDownload(session, 'not-a-uuid')).rejects.toMatchObject({ status: 404 })
    rows.length = 0
    await expect(readZipDownload(session, JOB)).rejects.toMatchObject({ status: 404 })
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BadRequestError, UpstreamError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/jobs-queue/repository', () => ({ insertJobIfAbsent: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSession: vi.fn() }))
vi.mock('@/lib/budgets/unasked-spend', () => ({ unaskedSpendAllowed: vi.fn() }))
vi.mock('./site-photo', () => ({ checkSitePhoto: vi.fn() }))

import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import { unaskedSpendAllowed } from '@/lib/budgets/unasked-spend'
import { insertJobIfAbsent } from '@/lib/jobs-queue/repository'
import { checkSitePhoto } from './site-photo'
import { runSitePhotoCheckJob } from './site-photo-job'
import { queueSitePhotoCheck, sitePhotoCheckJobId } from './site-photo-queue'

const PHOTO_ID = '6f1c2b0e-4a52-4c7e-9d0a-2f3b9a1c0d11'

const photo = (over: Partial<Document> = {}): Document =>
  ({
    id: PHOTO_ID,
    filename: 'Baustelle 2026-12-01 10-00-00.jpg',
    contentType: 'image/jpeg',
    collectionName: 'proj_abc',
    scope: 'project',
    projectId: 'p1',
    lifecycle: 'active',
    createdBy: 'user-1',
    ...over,
  }) as Document

const session = { userId: 'user-1', organizationId: 'org-1' }
const payload = { photoId: PHOTO_ID, projectId: 'p1', uploader: { userId: 'user-1', email: null } }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(insertJobIfAbsent).mockResolvedValue(true)
  vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(session as never)
  vi.mocked(unaskedSpendAllowed).mockResolvedValue(true)
})

describe('queueSitePhotoCheck', () => {
  it('queues one check per uploaded photo, as the person who uploaded it', async () => {
    expect(await queueSitePhotoCheck('org-1', photo())).toBe(true)

    expect(insertJobIfAbsent).toHaveBeenCalledWith({
      kind: 'site_photo_check',
      organizationId: 'org-1',
      priority: expect.any(Number),
      jobId: sitePhotoCheckJobId(PHOTO_ID),
      payload,
    })
    expect(sitePhotoCheckJobId(PHOTO_ID)).toBe(sitePhotoCheckJobId(PHOTO_ID))
  })

  it.each([
    ['a PDF', photo({ filename: 'Plan.pdf', contentType: 'application/pdf' })],
    ['a photo outside a project', photo({ scope: 'office_shelf', projectId: null } as Partial<Document>)],
    ['a photo in a restricted folder', photo({ collectionName: 'proj_abc_r0123456789ab' })],
    ['an archived photo', photo({ lifecycle: 'archived' })],
  ])('queues nothing for %s', async (_, document) => {
    expect(await queueSitePhotoCheck('org-1', document)).toBe(false)
    expect(insertJobIfAbsent).not.toHaveBeenCalled()
  })
})

describe('runSitePhotoCheckJob', () => {
  it('checks the photo as the uploader and records the upload as the checker', async () => {
    await runSitePhotoCheckJob('org-1', payload)

    expect(resolvePinnedRequesterSession).toHaveBeenCalledWith({ userId: 'user-1', email: null, organizationId: 'org-1' })
    expect(checkSitePhoto).toHaveBeenCalledWith(session, PHOTO_ID, { by: 'upload' })
  })

  it('asks no model once the budget is spent, or the uploader left', async () => {
    vi.mocked(unaskedSpendAllowed).mockResolvedValueOnce(false)
    await runSitePhotoCheckJob('org-1', payload)
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValueOnce(null)
    await runSitePhotoCheckJob('org-1', payload)

    expect(checkSitePhoto).not.toHaveBeenCalled()
  })

  it('ends on a refusal, and lets Hatchet try again when the model was not reached', async () => {
    vi.mocked(checkSitePhoto).mockRejectedValueOnce(new BadRequestError('not a photo'))
    await expect(runSitePhotoCheckJob('org-1', payload)).resolves.toBeUndefined()

    vi.mocked(checkSitePhoto).mockRejectedValueOnce(new UpstreamError('down'))
    await expect(runSitePhotoCheckJob('org-1', payload)).rejects.toBeInstanceOf(UpstreamError)
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const row = { id: '11111111-1111-4111-8111-111111111111', status: 'ready', newerVersion: null as string | null, runId: '22222222-2222-4222-8222-222222222222' as string | null, fileId: null as string | null, drawn: false }
let rows: Array<typeof row> = []

vi.mock('@/lib/db', () => ({ getDb: () => ({ select: () => ({ from: () => ({ where: () => ({ limit: async () => rows }) }) }) }) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, run: () => unknown) => run() }))
vi.mock('@/lib/files/client', () => ({ files: { file: vi.fn() } }))
vi.mock('@/lib/files/blobs', () => ({ storeBlob: vi.fn(), forgetBlobs: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJobIfAbsent: vi.fn(async () => true) }))
vi.mock('./model-shape-store', () => ({ modelShape: vi.fn() }))

import { enqueueJobIfAbsent } from '@/lib/jobs-queue/enqueue'
import { modelPicturePayloadSchema } from '@/lib/jobs-queue/types'
import { pictureOfDocument, queueModelPicture, runModelPictureJob } from './model-picture-store'
import { modelShape } from './model-shape-store'

const FILE = '33333333-3333-4333-8333-333333333333'

beforeEach(() => {
  vi.clearAllMocks()
  rows = [row]
})

describe('a model’s picture', () => {
  it('is there once it is stored', async () => {
    rows = [{ ...row, fileId: FILE, drawn: true }]
    expect(await pictureOfDocument('org-1', 'doc-1')).toEqual({ state: 'drawn', fileId: FILE })
  })

  it('is still to draw for a model that was read and never drawn', async () => {
    expect(await pictureOfDocument('org-1', 'doc-1')).toEqual({ state: 'to_draw', modelId: row.id, runId: row.runId })
  })

  it.each([
    ['no model was read', []],
    ['its model is being read', [{ ...row, status: 'extracting' }]],
    ['a newer version of its model is being read', [{ ...row, newerVersion: 'reading' }]],
    ['its model could not be read', [{ ...row, status: 'failed' }]],
    ['the drawing found nothing to draw', [{ ...row, drawn: true }]],
  ])('is not to be waited for when %s', async (_when, found) => {
    rows = found
    expect(await pictureOfDocument('org-1', 'doc-1')).toEqual({ state: 'none' })
  })
})

describe('queueModelPicture', () => {
  const jobIds = () => vi.mocked(enqueueJobIfAbsent).mock.calls.map(([job]) => job.jobId)

  it('queues one job however often a card asks, and another once the model is read anew', async () => {
    await queueModelPicture('org-1', 'doc-1', { modelId: row.id, runId: row.runId })
    await queueModelPicture('org-1', 'doc-1', { modelId: row.id, runId: row.runId })
    await queueModelPicture('org-1', 'doc-1', { modelId: row.id, runId: FILE })

    const [first, again, anew] = jobIds()
    expect(again).toBe(first)
    expect(anew).not.toBe(first)
  })

  it('queues a payload the job accepts, for a model read before runs had an id too', async () => {
    await queueModelPicture('org-1', 'doc-1', { modelId: row.id, runId: null })

    const [[job]] = vi.mocked(enqueueJobIfAbsent).mock.calls
    expect(job).toMatchObject({ kind: 'model_picture', organizationId: 'org-1' })
    expect(modelPicturePayloadSchema.parse(job.payload)).toEqual({ modelId: row.id, documentId: 'doc-1', runId: null })
  })
})

describe('runModelPictureJob', () => {
  it.each([
    ['was drawn already', { ...row, drawn: true }, row.runId],
    ['was read anew since', row, FILE],
  ])('does nothing for a model that %s', async (_what, found, runId) => {
    rows = [found]
    await runModelPictureJob('org-1', { modelId: row.id, documentId: 'doc-1', runId })
    expect(modelShape).not.toHaveBeenCalled()
  })
})

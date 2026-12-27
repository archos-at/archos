/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const TX = { tx: true }
const steps: string[] = []

vi.mock('@/lib/db', () => ({
  getDb: () => ({
    transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      steps.push('begin')
      try {
        const done = await run(TX)
        steps.push('commit')
        return done
      } catch (error) {
        steps.push('rollback')
        throw error
      }
    },
  }),
}))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/files/client', () => ({ files: { forgetDocument: vi.fn(), forgetFile: vi.fn() } }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn() }))
vi.mock('./forget-repository', () => ({ listFileIdsOnlyOf: vi.fn() }))
vi.mock('@/lib/files/kept-with-document', () => ({ blobsKeptWithDocument: vi.fn() }))
vi.mock('@/lib/project-decisions/deleted-documents', () => ({ wasOpenToProject: vi.fn(async () => true), keepWordsForProject: vi.fn(async () => steps.push('words')) }))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))
vi.mock('./repository/person-facts', () => ({ releaseSupersededBy: vi.fn() }))
vi.mock('./declare-changed', () => ({ declareOrLeaveToReconcile: vi.fn() }))

import { NotFoundError } from '@/lib/api/errors'
import { files } from '@/lib/files/client'
import { blobsKeptWithDocument } from '@/lib/files/kept-with-document'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { BFF_JOB_PRIORITY } from '@/lib/jobs-queue/types'
import { declareOrLeaveToReconcile } from './declare-changed'
import { listFileIdsOnlyOf } from './forget-repository'
import { releaseSupersededBy } from './repository/person-facts'
import { eraseDocument, runForgetDocument } from './forget'

const deleted = (count: number) =>
  vi.fn(async (executor: unknown) => {
    steps.push(executor === TX ? 'row in the transaction' : 'row outside it')
    return count
  })

beforeEach(() => {
  vi.clearAllMocks()
  steps.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(listFileIdsOnlyOf).mockImplementation(async () => {
    steps.push('list')
    return ['file-1', 'file-2']
  })
  vi.mocked(blobsKeptWithDocument).mockResolvedValue([])
  vi.mocked(enqueueJob).mockImplementation(async (job, executor) => {
    steps.push((executor as unknown) === TX ? `queue ${job.kind}` : `queue ${job.kind} outside it`)
    return { jobId: 'job-1' }
  })
  vi.mocked(files.forgetDocument).mockImplementation(async (_org, id) => {
    steps.push(`document ${id}`)
  })
  vi.mocked(files.forgetFile).mockImplementation(async (_org, id) => {
    steps.push(`file ${id}`)
  })
  vi.mocked(releaseSupersededBy).mockResolvedValue([])
})

describe('eraseDocument', () => {
  it('deletes the row and queues the forgetting of its files in one transaction, and forgets nothing while the row may still stay', async () => {
    await eraseDocument('doc-1', 'org-1', deleted(1))

    expect(steps).toEqual(['begin', 'list', 'words', 'row in the transaction', 'queue forget_document', 'commit'])
    expect(listFileIdsOnlyOf).toHaveBeenCalledWith('doc-1', 'org-1', TX)
    expect(blobsKeptWithDocument).toHaveBeenCalledWith('org-1', 'doc-1', TX)
    expect(enqueueJob).toHaveBeenCalledWith(
      { kind: 'forget_document', organizationId: 'org-1', payload: { documentId: 'doc-1', fileIds: ['file-1', 'file-2'] }, priority: BFF_JOB_PRIORITY.interactive },
      TX,
    )
    expect(files.forgetDocument).not.toHaveBeenCalled()
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('names the pictures kept with the document in the job too, each file once', async () => {
    vi.mocked(blobsKeptWithDocument).mockResolvedValue(['photo-1', 'thumbnail-1', 'view-1', 'file-2'])

    await eraseDocument('doc-1', 'org-1', deleted(1))

    expect(vi.mocked(enqueueJob).mock.calls[0]?.[0].payload).toEqual({
      documentId: 'doc-1',
      fileIds: ['file-1', 'file-2', 'photo-1', 'thumbnail-1', 'view-1'],
    })
  })

  it('keeps every file of a row whose delete fails, so the row still reads its bytes', async () => {
    const refused = vi.fn(async () => {
      throw new Error('legal hold: document doc-1 is covered by an active legal hold and cannot be deleted')
    })

    await expect(eraseDocument('doc-1', 'org-1', refused)).rejects.toThrow('legal hold')

    expect(steps).toEqual(['begin', 'list', 'words', 'rollback'])
    expect(enqueueJob).not.toHaveBeenCalled()
    expect(files.forgetDocument).not.toHaveBeenCalled()
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('keeps every file when no row was deleted, as another delete or a move came first', async () => {
    await expect(eraseDocument('doc-1', 'org-1', deleted(0))).rejects.toBeInstanceOf(NotFoundError)

    expect(steps).toEqual(['begin', 'list', 'words', 'row in the transaction', 'rollback'])
    expect(enqueueJob).not.toHaveBeenCalled()
  })

  it('takes the row back when the job is not stored, so a repeat finds it', async () => {
    vi.mocked(enqueueJob).mockRejectedValue(new Error('connection lost'))

    await expect(eraseDocument('doc-1', 'org-1', deleted(1))).rejects.toThrow('connection lost')

    expect(steps).toEqual(['begin', 'list', 'words', 'row in the transaction', 'rollback'])
    expect(files.forgetFile).not.toHaveBeenCalled()
  })
})

describe('the forget_document job', () => {
  const payload = { documentId: 'doc-1', fileIds: ['file-1', 'file-2'] }

  it('forgets the document in the file service, then every file the deleted row named', async () => {
    await runForgetDocument('org-1', payload, { last: false })

    expect(steps).toEqual(['document doc-1', 'file file-1', 'file file-2'])
  })

  it('fails the attempt when the service does not confirm a file, so the queue tries again', async () => {
    vi.mocked(files.forgetFile).mockImplementation(async (_org, id) => {
      if (id === 'file-2') throw new Error('files: 503')
    })

    await expect(runForgetDocument('org-1', payload, { last: false })).rejects.toThrow('files: 503')
    expect(console.error).not.toHaveBeenCalled()
  })

  it('names the files left stored after its last attempt', async () => {
    vi.mocked(files.forgetDocument).mockRejectedValue(new Error('files: 503'))

    await expect(runForgetDocument('org-1', payload, { last: true })).rejects.toThrow('files: 503')
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('doc-1'), 'file-1, file-2', expect.stringContaining('503'))
  })
})

describe('the Fassungen a deleted document replaced', () => {
  it('are no longer superseded and are declared again, so the index answers from them', async () => {
    vi.mocked(releaseSupersededBy).mockResolvedValue(['doc-older'])

    await eraseDocument('doc-1', 'org-1', deleted(1))

    expect(releaseSupersededBy).toHaveBeenCalledWith('org-1', 'doc-1')
    expect(declareOrLeaveToReconcile).toHaveBeenCalledWith('org-1', ['doc-older'], 'released revisions')
  })

  it('are left alone while the document is kept', async () => {
    await expect(eraseDocument('doc-1', 'org-1', deleted(0))).rejects.toBeInstanceOf(NotFoundError)
    expect(releaseSupersededBy).not.toHaveBeenCalled()
  })
})

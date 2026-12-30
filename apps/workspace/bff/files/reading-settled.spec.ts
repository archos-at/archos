/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./client', () => ({ files: { states: vi.fn() } }))
vi.mock('../documents/repository/lookup', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('../documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('../documents/revision-service', () => ({ linkChosenRevision: vi.fn().mockResolvedValue(false) }))
vi.mock('../documents/revision-link-names', () => ({ refreshRevisionLinkNames: vi.fn().mockResolvedValue(true) }))
vi.mock('../search/facets-projector', () => ({ projectReadings: vi.fn().mockResolvedValue(1) }))
vi.mock('../jobs-queue/enqueue', () => ({ enqueueJobIfAbsent: vi.fn().mockResolvedValue(true) }))
vi.mock('../jobs-queue/repository', () => ({ clearDeadJob: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./learned-records', () => ({
  storePageMapOf: vi.fn().mockResolvedValue(undefined),
  storePermitRecordOf: vi.fn().mockResolvedValue(undefined),
}))

import { makeDocument } from '@/test-utils/db-fixtures'
import { findDocumentInOrg } from '../documents/repository/lookup'
import { publishShelfChanged } from '../documents/shelf-live'
import { refreshRevisionLinkNames } from '../documents/revision-link-names'
import { linkChosenRevision } from '../documents/revision-service'
import { enqueueJobIfAbsent } from '../jobs-queue/enqueue'
import { clearDeadJob } from '../jobs-queue/repository'
import { projectReadings } from '../search/facets-projector'
import { files } from './client'
import { documentFacts, filesDocument, learned, searchable } from './files-document.fixtures'
import { storePageMapOf, storePermitRecordOf } from './learned-records'
import { runReadingSettled } from './reading-settled'
import { queueReadingSettled, readingSettledJobId } from './reading-settled-queue'

const ATTEMPT = { last: false }

describe('reading_settled', () => {
  beforeEach(() => vi.clearAllMocks())

  it('is queued once per revision of a document', async () => {
    await queueReadingSettled('org_1', 'doc-1', 4, {} as never)

    expect(vi.mocked(enqueueJobIfAbsent).mock.calls[0][0]).toMatchObject({ kind: 'reading_settled', jobId: readingSettledJobId('doc-1', 4), payload: { documentId: 'doc-1' } })
    expect(readingSettledJobId('doc-1', 4)).toBe(readingSettledJobId('doc-1', 4))
    expect(readingSettledJobId('doc-1', 5)).not.toBe(readingSettledJobId('doc-1', 4))
  })

  it('clears a dead job of the same revision first, so a row settled again at its revision is projected', async () => {
    const executor = {} as never
    await queueReadingSettled('org_1', 'doc-1', 5, executor)

    expect(vi.mocked(clearDeadJob).mock.calls).toEqual([[readingSettledJobId('doc-1', 5), executor]])
    expect(vi.mocked(clearDeadJob).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(enqueueJobIfAbsent).mock.invocationCallOrder[0])
  })

  it("stores the facets, the page map and the permit record from the service's current reading, then links the chosen Fassung", async () => {
    const facts = { ...documentFacts('Einreichplan', 'Grundriss'), document_type: 'submission_drawing' as const }
    const told = filesDocument('doc-1', searchable({ learned: { ...learned(facts), sheet: { page: 1, document_number: 'EP-101', revision: 'C' } } }))
    const row = makeDocument({ id: 'doc-1', status: 'completed' })
    vi.mocked(files.states).mockResolvedValue([told])
    vi.mocked(findDocumentInOrg).mockResolvedValue(row)

    await runReadingSettled('org_1', { documentId: 'doc-1' }, ATTEMPT)

    expect(projectReadings).toHaveBeenCalledWith('org_1', [
      expect.objectContaining({
        documentId: 'doc-1',
        metadata: expect.objectContaining({
          dossier: expect.objectContaining({ documentType: 'submission_drawing' }),
          revisionFacts: expect.objectContaining({ documentNumber: 'EP-101', revision: 'C' }),
        }),
      }),
    ])
    expect(storePageMapOf).toHaveBeenCalledWith('org_1', told)
    expect(storePermitRecordOf).toHaveBeenCalledWith('org_1', told)
    expect(linkChosenRevision).toHaveBeenCalledWith('org_1', row, ATTEMPT)
  })

  it('projects the document again once its Fassung is linked, so the search names what changed', async () => {
    vi.mocked(files.states).mockResolvedValue([filesDocument('doc-1', searchable())])
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-1', status: 'completed' }))
    vi.mocked(linkChosenRevision).mockResolvedValueOnce(true)

    await runReadingSettled('org_1', { documentId: 'doc-1' }, ATTEMPT)

    expect(projectReadings).toHaveBeenCalledTimes(2)
    expect(vi.mocked(linkChosenRevision).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(projectReadings).mock.invocationCallOrder[1])
  })

  it('tells the open pages again once the Fassung is linked, with the links read afresh, so the older sheet leaves the list by itself', async () => {
    vi.mocked(files.states).mockResolvedValue([filesDocument('doc-1', searchable())])
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-1', status: 'completed', scope: 'project', projectId: 'proj-1' }))
    vi.mocked(linkChosenRevision).mockResolvedValueOnce(true)

    await runReadingSettled('org_1', { documentId: 'doc-1' }, ATTEMPT)

    const [linked, reread] = [linkChosenRevision, refreshRevisionLinkNames].map((step) => vi.mocked(step).mock.invocationCallOrder[0])
    expect(linked).toBeLessThan(reread)
    expect(reread).toBeLessThan(vi.mocked(publishShelfChanged).mock.invocationCallOrder[1])
  })

  it('tells the open pages of the shelf once what the file says is stored, and not before', async () => {
    vi.mocked(files.states).mockResolvedValue([filesDocument('doc-1', searchable())])
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-1', status: 'completed', scope: 'project', projectId: 'proj-1' }))

    await runReadingSettled('org_1', { documentId: 'doc-1' }, ATTEMPT)

    expect(publishShelfChanged).toHaveBeenCalledExactlyOnceWith('org_1', { kind: 'project', projectId: 'proj-1' })
    expect(vi.mocked(projectReadings).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(publishShelfChanged).mock.invocationCallOrder[0])
  })

  it('fails the attempt when a store fails, so the job is tried again', async () => {
    vi.mocked(files.states).mockResolvedValue([filesDocument('doc-1', searchable())])
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-1', status: 'completed' }))
    vi.mocked(storePageMapOf).mockRejectedValueOnce(new Error('the file service is slow'))

    await expect(runReadingSettled('org_1', { documentId: 'doc-1' }, ATTEMPT)).rejects.toThrow('the file service is slow')
    expect(linkChosenRevision).not.toHaveBeenCalled()
  })

  it('does nothing once the document is read again or its row left completed', async () => {
    vi.mocked(files.states).mockResolvedValue([filesDocument('doc-1', { state: 'reading' })])
    await runReadingSettled('org_1', { documentId: 'doc-1' }, ATTEMPT)

    vi.mocked(files.states).mockResolvedValue([filesDocument('doc-1', searchable())])
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-1', status: 'processing' }))
    await runReadingSettled('org_1', { documentId: 'doc-1' }, ATTEMPT)

    expect(projectReadings).not.toHaveBeenCalled()
    expect(publishShelfChanged).not.toHaveBeenCalled()
    expect(storePageMapOf).not.toHaveBeenCalled()
  })
})

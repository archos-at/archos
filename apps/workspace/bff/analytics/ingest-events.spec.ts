/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const captureServer = vi.hoisted(() => vi.fn(() => true))
const captureException = vi.hoisted(() => vi.fn())
vi.mock('./posthog-server', () => ({ captureServer, getPosthogServer: () => ({ captureException }) }))

import {
  announceDocumentUploaded,
  announceIngestStarted,
  announceIngestsFinished,
  errorReasonOf,
  failureReasonOf,
  fileTypeOf,
  resetIngestFailureLimiterForTests,
  uploadShelfOf,
  type FinishedIngest,
} from './ingest-events'

const propertiesOf = (n: number): Record<string, unknown> =>
  (captureServer.mock.calls[n] as unknown as [{ properties: Record<string, unknown> }])[0].properties

const ingest = (overrides: Partial<FinishedIngest> = {}): FinishedIngest => ({
  documentId: 'doc-1',
  filename: 'a.pdf',
  status: 'completed',
  ...overrides,
})

describe('fileTypeOf', () => {
  it('keeps a plain extension, lower-cased, and nothing of the name', () => {
    expect(fileTypeOf('Grundriss EG.PDF')).toBe('pdf')
    expect(fileTypeOf('modell.v2.ifc')).toBe('ifc')
  })

  it('says none for a name without one and other for one that is not plain', () => {
    expect(fileTypeOf('LICENSE')).toBe('none')
    expect(fileTypeOf('Bauakt.Schlussbericht Teil 1')).toBe('other')
    expect(fileTypeOf('weird.extension-too-long')).toBe('other')
  })
})

describe('announceIngestsFinished', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends one personless event per finished upload, in its organization', () => {
    announceIngestsFinished(
      'org-1',
      [
        ingest({ pageCount: 3, chunkCount: 9, screening: 'clean', attempt: 2 }),
        ingest({ documentId: 'doc-2', filename: 'b.docx', status: 'quarantined', screening: 'quarantined' }),
      ],
      'push',
      1_000_000
    )

    expect(captureServer).toHaveBeenCalledTimes(2)
    expect(captureServer).toHaveBeenNthCalledWith(1, {
      event: 'document_ingest_finished',
      distinctId: null,
      organizationId: 'org-1',
      properties: {
        document_id: 'doc-1',
        upload_id: undefined,
        attempt: 2,
        status: 'completed',
        screening: 'clean',
        error_reason: undefined,
        error_category: undefined,
        retryable: undefined,
        file_type: 'pdf',
        page_count: 3,
        chunk_count: 9,
        duration_ms: undefined,
        queue_wait_ms: undefined,
        processing_ms: undefined,
        settled_by: 'push',
      },
    })
    expect(captureServer).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        properties: expect.objectContaining({ status: 'quarantined', file_type: 'docx', document_id: 'doc-2' }),
      })
    )
  })

  it('carries which path settled the row', () => {
    announceIngestsFinished('org-1', [ingest()], 'read')
    announceIngestsFinished('org-1', [ingest()], 'sweep')

    expect([propertiesOf(0).settled_by, propertiesOf(1).settled_by]).toEqual(['read', 'sweep'])
  })

  it('sends the stored failure class for a failed row only, and never the filename', () => {
    announceIngestsFinished(
      'org-1',
      [
        ingest({ status: 'failed', failureCategory: 'deterministic', filename: 'Bescheid Müller.pdf' }),
        ingest({ status: 'completed', failureCategory: 'transient' }),
        ingest({ status: 'failed', failureCategory: null }),
      ],
      'push'
    )

    expect(propertiesOf(0).error_category).toBe('deterministic')
    expect(propertiesOf(1).error_category).toBeUndefined()
    expect(propertiesOf(2).error_category).toBeUndefined()
    expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Müller')
  })

  it('omits an attempt the row does not carry', () => {
    announceIngestsFinished('org-1', [ingest({ attempt: null }), ingest({ attempt: 1 })], 'read')

    expect([propertiesOf(0).attempt, propertiesOf(1).attempt]).toEqual([undefined, 1])
  })

  it('sends the job’s own clock as the reconcile measured it (`documents/ingest-timing.ts`)', () => {
    announceIngestsFinished('org-1', [ingest({ queueWaitMs: 4_000, processingMs: 90_000 }), ingest({ queueWaitMs: null, processingMs: null })], 'push')

    expect([propertiesOf(0).queue_wait_ms, propertiesOf(0).processing_ms]).toEqual([4_000, 90_000])
    expect([propertiesOf(1).queue_wait_ms, propertiesOf(1).processing_ms]).toEqual([undefined, undefined])
  })

  it('sends where the worked time went and how much was read, flat like the durations', () => {
    announceIngestsFinished(
      'org-1',
      [
        ingest({
          status: 'failed',
          stageSeconds: { text: 1.2, vision: 25.4, dossier: 3 },
          reading: { pages: 1, pagesFullyRead: 0, pagesNotRead: 1, pagesOverRenderCap: 0, rastersOverCap: 2 },
        }),
        ingest({ pageCount: 12 }),
      ],
      'push'
    )

    expect(propertiesOf(0)).toMatchObject({
      text_s: 1.2,
      vision_s: 25.4,
      dossier_s: 3,
      pages_fully_read: 0,
      pages_not_read: 1,
      pages_over_render_cap: 0,
      rasters_over_cap: 2,
      page_count: 1,
    })
    expect(propertiesOf(0)).not.toHaveProperty('ocr_s')
    expect(propertiesOf(1)).toMatchObject({ page_count: 12, pages_not_read: undefined })
  })

  it('measures the duration from the row’s last write, and omits it when there is none', () => {
    const now = Date.parse('2026-10-10T12:00:00Z')

    announceIngestsFinished(
      'org-1',
      [
        ingest({ updatedAt: '2026-10-10T11:58:30Z' }),
        ingest({ updatedAt: 'not a date' }),
        ingest({ updatedAt: '2026-10-10T12:05:00Z' }),
      ],
      'read',
      now
    )

    expect([0, 1, 2].map((n) => propertiesOf(n).duration_ms)).toEqual([90_000, undefined, 0])
  })

  it('sends nothing for no finished uploads', () => {
    announceIngestsFinished('org-1', [], 'push')

    expect(captureServer).not.toHaveBeenCalled()
  })

  it('joins the attempt to its document, batch and failure class, and splits queueing from work', () => {
    announceIngestsFinished(
      'org-1',
      [
        {
          documentId: 'doc-1',
          filename: 'a.pdf',
          status: 'failed',
          attempt: 2,
          uploadId: 'batch-1',
          fileBytes: 2_400_000,
          errorMessage: 'interrupted: lost',
          failureCategory: 'transient',
          queueWaitMs: 4_000,
          processingMs: 9_000,
        },
      ],
      'read'
    )

    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({
        properties: expect.objectContaining({
          document_id: 'doc-1',
          attempt: 2,
          upload_id: 'batch-1',
          file_bytes: 2_400_000,
          error_reason: 'interrupted',
          error_category: 'transient',
          queue_wait_ms: 4_000,
          processing_ms: 9_000,
        }),
      })
    )
  })

  it('says why a held file was held by kind alone, never the office’s term or a sample', () => {
    const verdict = {
      reasons: [
        { kind: 'term', term: 'Lohnzettel Meier', count: 1, pages: [2] },
        { kind: 'credit_card', count: 3, pages: [1], sample: '4111 •••• •••• 1111' },
        { kind: 'credit_card', count: 1, pages: [4] },
        { kind: 'passport', count: 1, pages: [5] },
      ],
    }
    announceIngestsFinished(
      'org-1',
      [
        ingest({ status: 'quarantined', screening: 'quarantined', quarantine: verdict }),
        ingest({ status: 'quarantined', screening: 'quarantined', quarantine: null }),
        ingest({ status: 'quarantined', screening: 'quarantined', quarantine: { reasons: [] } }),
        ingest({ status: 'completed', quarantine: verdict }),
      ],
      'push'
    )

    expect([0, 1, 2, 3].map((n) => propertiesOf(n).hold_kinds)).toEqual(['credit_card,other,term', 'unknown', 'unknown', undefined])
    const sent = JSON.stringify(captureServer.mock.calls)
    expect(sent).not.toContain('Lohnzettel')
    expect(sent).not.toContain('4111')
  })

  it('says not_run when the job carried no screening, instead of leaving the value out', () => {
    announceIngestsFinished('org-1', [ingest()], 'read')

    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ properties: expect.objectContaining({ screening: 'not_run' }) })
    )
  })
})

describe('announceDocumentUploaded', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends one event per stored file, as the uploader, with its source and no name', () => {
    announceDocumentUploaded('org-1', 'user-1', { source: 'mail', filename: 'Plan.PDF', documentId: 'doc-1', uploadId: null })

    expect(captureServer).toHaveBeenCalledWith({
      event: 'document_uploaded',
      distinctId: 'user-1',
      organizationId: 'org-1',
      properties: {
        source: 'mail',
        file_count: 1,
        document_id: 'doc-1',
        upload_id: undefined,
        file_type: 'pdf',
        replaced: false,
        shelf: undefined,
      },
    })
    expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Plan')
  })
})

describe('announceDocumentUploaded: shelf and agent source', () => {
  beforeEach(() => vi.clearAllMocks())

  it('carries the shelf the document was stored on', () => {
    announceDocumentUploaded('org-1', 'user-1', {
      source: 'web',
      filename: 'a.pdf',
      documentId: 'doc-1',
      shelf: uploadShelfOf('personal'),
    })

    expect(propertiesOf(0)).toMatchObject({ source: 'web', shelf: 'personal_shelf' })
    expect(uploadShelfOf('project')).toBe('project')
    expect(uploadShelfOf('office_shelf')).toBe('office_shelf')
  })

  it('sends an agent-written document with source agent', () => {
    announceDocumentUploaded('org-1', 'user-1', { source: 'agent', filename: 'Bericht.md', documentId: 'doc-2', shelf: 'project' })

    expect(propertiesOf(0)).toMatchObject({ source: 'agent', file_type: 'md', shelf: 'project', document_id: 'doc-2' })
  })
})

describe('errorReasonOf', () => {
  it('keeps only the machine prefix of a message', () => {
    expect(errorReasonOf('interrupted: ingestion stopped when the service restarted')).toBe('interrupted')
    expect(errorReasonOf('Kein Text in Grundriss Meier.pdf gefunden')).toBe('unknown')
    expect(errorReasonOf(null)).toBeUndefined()
  })
})

describe('failureReasonOf', () => {
  it("takes the worker's reason, else the message prefix, and never a value that is not a slug", () => {
    expect(failureReasonOf({ errorMessage: 'Meier GmbH.pdf is encrypted', failureReason: 'encrypted' })).toBe('encrypted')
    expect(failureReasonOf({ errorMessage: 'interrupted: lost', failureReason: null })).toBe('interrupted')
    expect(failureReasonOf({ errorMessage: 'interrupted: lost', failureReason: 'unknown' })).toBe('interrupted')
    expect(failureReasonOf({ errorMessage: 'Meier GmbH.pdf is encrypted', failureReason: 'Meier GmbH' })).toBe('unknown')
    expect(failureReasonOf({ errorMessage: 'Meier GmbH.pdf is encrypted' })).toBe('unknown')
    expect(failureReasonOf({ errorMessage: null, failureReason: null })).toBeUndefined()
  })
})

describe('a failed ingest', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetIngestFailureLimiterForTests()
  })

  const failed = {
    documentId: 'doc-1',
    filename: 'Grundriss Meier.pdf',
    status: 'failed' as const,
    errorMessage: 'interrupted: the ingestion job was lost; Meier GmbH',
    failureCategory: 'transient',
    retryable: true,
    attempt: 2,
  }

  it('says why on the event, never the text, and reports an exception with office and document', () => {
    announceIngestsFinished('org-1', [failed], 'read', 1_000)

    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({
        properties: expect.objectContaining({
          document_id: 'doc-1',
          error_reason: 'interrupted',
          error_category: 'transient',
          retryable: true,
          attempt: 2,
        }),
      })
    )
    expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Meier')
    const [error, , properties] = captureException.mock.calls[0] as unknown as [Error, unknown, Record<string, unknown>]
    expect(error.message).toBe('document ingest failed: interrupted')
    expect(properties).toMatchObject({ organization_id: 'org-1', document_id: 'doc-1', error_reason: 'interrupted' })
  })

  it.each([
    ['no_content', 'No content extracted (file may be password-protected, corrupted, or empty)'],
    ['encrypted', 'Meier GmbH.pdf is encrypted'],
    ['raw_binary_content', 'Raw PDF/binary content detected; refusing to index'],
  ])('names a failure without a prefix %s on the event and the exception', (failureReason, errorMessage) => {
    announceIngestsFinished(
      'org-1',
      [{ ...failed, errorMessage, failureReason, failureCategory: 'deterministic', retryable: false }],
      'read',
      1_000
    )

    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({
        properties: expect.objectContaining({ error_reason: failureReason, error_category: 'deterministic' }),
      })
    )
    const [error, , properties] = captureException.mock.calls[0] as unknown as [Error, unknown, Record<string, unknown>]
    expect(error.message).toBe(`document ingest failed: ${failureReason}`)
    expect(properties).toMatchObject({ error_reason: failureReason, error_category: 'deterministic' })
    expect(JSON.stringify([captureServer.mock.calls, captureException.mock.calls])).not.toContain('Meier')
  })

  it('spends five exceptions per reason in a window, and still sends every event', () => {
    announceIngestsFinished('org-1', Array.from({ length: 109 }, () => failed), 'read', 1_000)

    expect(captureServer).toHaveBeenCalledTimes(109)
    expect(captureException).toHaveBeenCalledTimes(5)
  })

  it('reports no exception for a completed or quarantined ingest', () => {
    announceIngestsFinished('org-1', [ingest(), ingest({ documentId: 'doc-2', filename: 'b.pdf', status: 'quarantined' })], 'read')
    expect(captureException).not.toHaveBeenCalled()
  })
})

describe('announceIngestStarted', () => {
  it('sends the start with the document, job, extension and attempt, never the name', () => {
    announceIngestStarted('org-1', { documentId: 'doc-1', filename: 'Plan Meier.PDF', attempt: 1, jobId: 'job-1' })

    expect(captureServer).toHaveBeenCalledWith({
      event: 'document_ingest_started',
      distinctId: null,
      organizationId: 'org-1',
      properties: { document_id: 'doc-1', job_id: 'job-1', file_type: 'pdf', attempt: 1 },
    })
  })
})

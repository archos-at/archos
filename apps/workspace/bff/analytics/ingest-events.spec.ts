/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const captureServer = vi.hoisted(() => vi.fn(() => true))
const captureException = vi.hoisted(() => vi.fn())
vi.mock('./posthog-server', () => ({ captureServer, getPosthogServer: () => ({ captureException }) }))

import {
  announceDocumentUploaded,
  announceIngestFailed,
  announceIngestStarted,
  announceIngestsFinished,
  failureReasonOf,
  fileTypeOf,
  resetIngestFailureLimiterForTests,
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

  it('sends nothing for no finished uploads', () => {
    announceIngestsFinished('org-1', [], 'push')

    expect(captureServer).not.toHaveBeenCalled()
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

describe('failureReasonOf', () => {
  it('names the reason a failed reading stored, and unknown for any other text', () => {
    expect(failureReasonOf({ status: 'failed', errorMessage: 'encrypted' })).toBe('encrypted')
    expect(failureReasonOf({ status: 'failed', errorMessage: 'allowance_spent' })).toBe('allowance_spent')
    expect(failureReasonOf({ status: 'failed', errorMessage: 'Meier GmbH.pdf is encrypted' })).toBe('unknown')
    expect(failureReasonOf({ status: 'completed', errorMessage: null })).toBeUndefined()
  })
})

describe('the time a reading took', () => {
  beforeEach(() => vi.clearAllMocks())

  it('counts from the declaration that asked for the reading', () => {
    announceIngestsFinished('org-1', [ingest({ declaredAt: '2026-12-01T10:00:00.000Z' })], 'push', Date.parse('2026-12-01T10:01:30.000Z'))

    expect(propertiesOf(0).duration_ms).toBe(90_000)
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
    errorMessage: 'crashed',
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
          error_reason: 'crashed',
          error_category: 'transient',
          retryable: true,
          attempt: 2,
        }),
      })
    )
    expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Meier')
    const [error, { properties }] = captureException.mock.calls[0] as unknown as [Error, { properties: Record<string, unknown> }]
    expect(error.message).toBe('document ingest failed: crashed')
    expect(properties).toMatchObject({ organization_id: 'org-1', document_id: 'doc-1', error_reason: 'crashed' })
  })

  it.each(['encrypted', 'unsupported', 'dispatch_failed'])('names the reason %s on the event and the exception', (reason) => {
    announceIngestsFinished('org-1', [{ ...failed, errorMessage: reason, failureCategory: 'deterministic', retryable: false }], 'read', 1_000)

    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ properties: expect.objectContaining({ error_reason: reason, error_category: 'deterministic' }) })
    )
    const [error, { properties }] = captureException.mock.calls[0] as unknown as [Error, { properties: Record<string, unknown> }]
    expect(error.message).toBe(`document ingest failed: ${reason}`)
    expect(properties).toMatchObject({ error_reason: reason, error_category: 'deterministic' })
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

describe('announceIngestFailed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetIngestFailureLimiterForTests()
  })

  const withoutFile = {
    id: 'doc-9',
    filename: 'Einreichplan Meier.pdf',
    errorMessage: 'bytes_missing',
    ingestFailureCategory: 'deterministic' as const,
    ingestRetryable: false,
    ingestAttempts: 3,
    uploadBatchId: 'batch-1',
    fileSize: 2048,
  }

  it.each(['declaration', 'copy_job'] as const)(
    'announces a document the BFF failed for a missing file from the %s as the reading path does, with where it was found',
    (failedBy) => {
      announceIngestFailed('org-1', withoutFile, failedBy)

      expect(captureServer).toHaveBeenCalledWith({
        event: 'document_ingest_finished',
        distinctId: null,
        organizationId: 'org-1',
        properties: {
          document_id: 'doc-9',
          upload_id: 'batch-1',
          file_bytes: 2048,
          attempt: 3,
          status: 'failed',
          screening: 'not_run',
          hold_kinds: undefined,
          error_reason: 'bytes_missing',
          error_category: 'deterministic',
          retryable: false,
          file_type: 'pdf',
          page_count: undefined,
          chunk_count: undefined,
          duration_ms: undefined,
          settled_by: failedBy,
        },
      })
      expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Meier')
      const [error, { properties }] = captureException.mock.calls[0] as unknown as [Error, { properties: Record<string, unknown> }]
      expect(error.message).toBe('document ingest failed: bytes_missing')
      expect(properties).toMatchObject({ organization_id: 'org-1', document_id: 'doc-9', settled_by: failedBy })
    }
  )

  it('announces a spent allowance without reporting it as an exception: the office used its own budget, nothing broke', () => {
    announceIngestFailed('org-1', { ...withoutFile, errorMessage: 'allowance_spent', ingestFailureCategory: null, ingestRetryable: null }, 'declaration')

    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ properties: expect.objectContaining({ error_reason: 'allowance_spent', settled_by: 'declaration' }) })
    )
    expect(captureException).not.toHaveBeenCalled()
  })
})

describe('announceIngestStarted', () => {
  it('sends the start with the document, round, extension and attempt, never the name', () => {
    announceIngestStarted('org-1', { documentId: 'doc-1', filename: 'Plan Meier.PDF', attempt: 1, round: 2 })

    expect(captureServer).toHaveBeenCalledWith({
      event: 'document_ingest_started',
      distinctId: null,
      organizationId: 'org-1',
      properties: { document_id: 'doc-1', round: 2, file_type: 'pdf', attempt: 1 },
    })
  })
})

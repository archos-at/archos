import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { INGEST_ALLOWANCE_SPENT_MESSAGE, INGEST_DISPATCH_FAILED_MESSAGE } from '@/lib/files/declaration'
import { failureMessageOf } from '@/lib/files/state-mapping'
import {
  BFF_FAILURE_PHRASES,
  classifyIngestFailure,
  failedWhileReading,
  INGEST_FAILURE_PREFIXES,
  ingestFailureSentence,
  type IngestFailureKind,
} from './ingest-failure'

const BACKEND_MESSAGES: Array<[string, IngestFailureKind]> = [
  [
    'office_rendition_required: Word and presentation files are indexed from their PDF rendition, and none could be read (conversion disabled or failed, or the download failed)',
    'rendition_failed',
  ],
  [
    'original_download_failed: the uploaded file could not be read from storage for indexing (the link expired, the object is gone, or storage was unreachable)',
    'download_failed',
  ],
  ['interrupted: ingestion stopped when the service restarted; retry to index this file', 'interrupted'],
  ['unreadable_job: the queued ingestion job could not be read; retry to index this file', 'dispatch_failed'],
  [
    'vlm_not_configured: scanned PDF pages need a vision model to be transcribed (VLM_API_KEY)',
    'vision_not_configured',
  ],
  ['vlm_not_configured: image ingestion requires VLM_API_KEY', 'vision_not_configured'],
  ['document_deleted: the document was deleted while it was being ingested', 'deleted'],
  [
    'screening_unavailable: the screening policy in this job could not be applied; nothing of the file was read',
    'screening_unavailable',
  ],
  ['No content extracted (file may be password-protected, corrupted, or empty)', 'empty'],
  ['Request timed out after 180s', 'timeout'],
  ['httpx.ReadTimeout: timeout', 'timeout'],
  ['Image could not be decoded or captioned (corrupted file or VLM failure)', 'unknown'],
  ['PDF is encrypted', 'unknown'],
  ['some_new_reason: text nobody mapped yet', 'unknown'],
]

describe('classifyIngestFailure', () => {
  it.each(BACKEND_MESSAGES)('%s → %s', (message, kind) => {
    expect(classifyIngestFailure(message)).toMatchObject({ kind, raw: message })
  })

  it('reads the page counts out of pdf_pages_unreadable', () => {
    expect(classifyIngestFailure('pdf_pages_unreadable: 7 of 12 pages could not be read')).toEqual({
      kind: 'unreadable_pages',
      failed: 7,
      total: 12,
      raw: 'pdf_pages_unreadable: 7 of 12 pages could not be read',
    })
  })

  it.each([
    [INGEST_DISPATCH_FAILED_MESSAGE, 'dispatch_failed'],
    [INGEST_ALLOWANCE_SPENT_MESSAGE, 'allowance_spent'],
    [failureMessageOf('encrypted'), 'empty'],
    [failureMessageOf('unreadable'), 'empty'],
    [failureMessageOf('bytes_missing'), 'download_failed'],
    [failureMessageOf('crashed'), 'interrupted'],
    [failureMessageOf('gave_up'), 'timeout'],
  ] as const)('classifies the message the web app writes: %s', (message, kind) => {
    expect(BFF_FAILURE_PHRASES).toHaveProperty([message], kind)
    expect(classifyIngestFailure(message)?.kind).toBe(kind)
  })

  it.each([
    ['The PDF version of this file could not be created', 'rendition_failed'],
    ['This DXF drawing could not be read', 'drawing_unreadable'],
  ] as const)('still classifies %s, which a row read before the file service carries', (message, kind) => {
    expect(classifyIngestFailure(message)?.kind).toBe(kind)
  })

  it.each(['unsupported', 'refused'] as const)('has no sentence of its own for a read that failed as %s', (reason) => {
    expect(classifyIngestFailure(failureMessageOf(reason))?.kind).toBe('unknown')
  })

  it('returns null for no message', () => {
    expect(classifyIngestFailure(null)).toBeNull()
    expect(classifyIngestFailure(undefined)).toBeNull()
    expect(classifyIngestFailure('   ')).toBeNull()
  })

  it('only takes a known prefix at the very start', () => {
    expect(classifyIngestFailure('see interrupted: later')?.kind).toBe('unknown')
  })
})

describe('ingestFailureSentence', () => {
  const kinds = new Set<IngestFailureKind>([
    ...Object.values(INGEST_FAILURE_PREFIXES),
    ...Object.values(BFF_FAILURE_PHRASES),
    'timeout',
    'empty',
    'unknown',
  ])

  it.each(['en', 'de'] as const)('has a sentence for every category in %s', (locale) => {
    const t = translatorFor(filesCopy, locale)
    for (const kind of kinds) {
      const failure =
        kind === 'unreadable_pages' ? { kind, failed: 1, total: 2, raw: 'x' } : { kind, raw: 'x' }
      const sentence = ingestFailureSentence(failure, t)
      expect(sentence).not.toContain('ingestFailure.')
      expect(sentence).not.toMatch(/[a-z]+_[a-z_]+:/)
    }
  })

  it('puts the page counts in the sentence', () => {
    const t = translatorFor(filesCopy, 'de')
    const failure = classifyIngestFailure('pdf_pages_unreadable: 7 of 12 pages could not be read')
    expect(failure && ingestFailureSentence(failure, t)).toMatch(/^7 von 12 Seiten/)
  })
})

describe('failedWhileReading', () => {
  it('is true once the server holds the file', () => {
    expect(failedWhileReading({ serverFileId: 'doc-1' })).toBe(true)
    expect(failedWhileReading({ jobId: 'job-1' })).toBe(true)
    expect(failedWhileReading({})).toBe(false)
  })
})

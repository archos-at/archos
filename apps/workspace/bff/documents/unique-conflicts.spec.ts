/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import {
  DocumentDeletedError,
  LiveFilenameTakenError,
  mapDocumentInsertError,
  mapVersionInsertError,
  ReplacedDocumentGoneError,
  RACED_UPLOAD_ATTEMPTS,
  retryRacedUpload,
  UploadAlreadyMadeError,
} from './unique-conflicts'

function violation(constraintName: string): Error {
  return new Error('Failed query: …', {
    cause: Object.assign(new Error('duplicate key'), { code: '23505', constraint_name: constraintName }),
  })
}

describe('mapDocumentInsertError', () => {
  it('names a document the same sending already made', () => {
    expect(mapDocumentInsertError(violation('documents_pkey'), 'x')).toBeInstanceOf(UploadAlreadyMadeError)
  })

  it('leaves every other 23505 on documents alone', () => {
    const other = violation('uniq_documents_authored_ref_producer_per_project')
    expect(mapDocumentInsertError(other, 'x')).toBe(other)
  })

  it('leaves a non-unique failure alone', () => {
    const other = new Error('boom')
    expect(mapDocumentInsertError(other, 'x')).toBe(other)
  })
})

describe('mapVersionInsertError', () => {
  it('leaves a clash on the version number alone — that one is a missing lock, a 500', () => {
    const other = violation('document_versions_document_id_version_number_key')
    expect(mapVersionInsertError(other, 'doc_1')).toBe(other)
  })

  it('leaves the published-version index alone', () => {
    const other = violation('uniq_document_versions_published_per_document')
    expect(mapVersionInsertError(other, 'doc_1')).toBe(other)
  })
})

describe('retryRacedUpload', () => {
  it('runs the attempt once more when a concurrent first upload won the name', async () => {
    const attempt = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new LiveFilenameTakenError('plan.pdf'))
      .mockResolvedValueOnce('as a new version')

    await expect(retryRacedUpload(attempt)).resolves.toBe('as a new version')
    expect(attempt).toHaveBeenCalledTimes(2)
  })

  it('retries a few times, and the last loss is a 409', async () => {
    const attempt = vi.fn<() => Promise<string>>().mockRejectedValue(new LiveFilenameTakenError('plan.pdf'))

    await expect(retryRacedUpload(attempt)).rejects.toMatchObject({ status: 409 })
    expect(attempt).toHaveBeenCalledTimes(RACED_UPLOAD_ATTEMPTS)
  })

  it('runs the attempt once more when the document a re-upload replaced was deleted', async () => {
    const attempt = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new ReplacedDocumentGoneError('doc_1'))
      .mockResolvedValueOnce('as a first upload')

    await expect(retryRacedUpload(attempt)).resolves.toBe('as a first upload')
    expect(attempt).toHaveBeenCalledTimes(2)
  })

  it('does not retry a document deleted after the upload wrote it', async () => {
    const attempt = vi.fn<() => Promise<string>>().mockRejectedValue(new DocumentDeletedError('doc_1'))

    await expect(retryRacedUpload(attempt)).rejects.toBeInstanceOf(DocumentDeletedError)
    expect(attempt).toHaveBeenCalledTimes(1)
  })

  it('does not retry any other failure', async () => {
    const refusal = new Error('quota')
    const attempt = vi.fn<() => Promise<string>>().mockRejectedValue(refusal)

    await expect(retryRacedUpload(attempt)).rejects.toBe(refusal)
    expect(attempt).toHaveBeenCalledTimes(1)
  })
})

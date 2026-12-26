/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { Document } from '@/lib/db/schema/documents'
import type { FilesDocument } from '@/lib/files-contract/types.generated'
import { makeDocument } from '@/test-utils/db-fixtures'
import { FILE_ID, filesDocument, held, searchable } from './files-document.fixtures'
import { changeOf } from './state-mapping'

const JUDGED = `sha256:${'cd'.repeat(32)}`
const SCREENED: FilesDocument['reading'] = {
  priority: 'normal',
  facts: { filed_mail: false },
  screening: { check: 'policy' },
}

function declared(overrides: Partial<Document> = {}, metadata: Record<string, unknown> = {}): Document {
  return makeDocument({
    id: 'doc-1',
    status: 'pending',
    metadata: { filesFile: FILE_ID, filesRound: 0, ingestContentHash: JUDGED, bffJobId: 'job-1', ...metadata },
    ...overrides,
  })
}

describe('changeOf', () => {
  it('ignores a push about a file the row no longer names', () => {
    expect(changeOf(declared(), filesDocument('doc-1', searchable(), { file: '00000000-0000-4000-8000-000000000099' }))).toBeNull()
  })

  it('changes nothing for a forgotten document whose row is still there', () => {
    expect(changeOf(declared({ status: 'completed' }), filesDocument('doc-1', { state: 'forgotten' }))).toBeNull()
  })

  it('completes a searchable document with the screening outcome and the hash the declaration judged', () => {
    const change = changeOf(declared(), filesDocument('doc-1', searchable({ screened: 'partial' }), { round: 2, reading: SCREENED }))

    expect(change).toMatchObject({
      status: 'completed',
      errorMessage: null,
      quarantine: null,
      screeningOutcome: 'partial',
      screenedHash: JUDGED,
      judged: { judgedHash: JUDGED, passed: true },
    })
    expect(change?.metadata).toMatchObject({ filesRead: { file: FILE_ID, round: 2 } })
    expect(change?.metadata).not.toHaveProperty('bffJobId')
  })

  it('writes no outcome for a reading declared with the screening off, so the outcome on the row stays', () => {
    const change = changeOf(declared(), filesDocument('doc-1', searchable({ screened: 'unchecked' })))

    expect(change).toMatchObject({ status: 'completed', screenedHash: JUDGED, judged: { judgedHash: JUDGED, passed: true } })
    expect(change).not.toHaveProperty('screeningOutcome')
  })

  it.each(['EG.dwg', 'Haus.rvt'])('passes %s as unchecked once it is filed, so the whole project sees it', (filename) => {
    expect(changeOf(declared({ filename }), filesDocument('doc-1', { state: 'kept' }))).toMatchObject({
      status: 'stored',
      screeningOutcome: 'unchecked',
      screenedHash: JUDGED,
      judged: { judgedHash: JUDGED, passed: true },
    })
  })

  it('gives a kept file of a readable format no verdict', () => {
    expect(changeOf(declared({ filename: 'EG.pdf' }), filesDocument('doc-1', { state: 'kept' }))).not.toHaveProperty('screeningOutcome')
  })

  it.each(['Anfrage.eml', 'Anfrage.msg'])('gives %s no verdict, so a person releases it to the project', (filename) => {
    const change = changeOf(declared({ filename }), filesDocument('doc-1', { state: 'kept' }))
    expect(change).toMatchObject({ status: 'stored' })
    expect(change).not.toHaveProperty('screeningOutcome')
    expect(change).not.toHaveProperty('screenedHash')
  })

  it('passes an e-mail its uploader released, for exactly those bytes', () => {
    const kept = filesDocument('doc-1', { state: 'kept' })
    const mail = { filename: 'Anfrage.eml' }
    expect(changeOf(declared(mail, { mailReleasedHash: JUDGED }), kept)).toMatchObject({ screeningOutcome: 'released', screenedHash: JUDGED })
    expect(changeOf(declared(mail, { mailReleasedHash: 'sha256:other' }), kept)).not.toHaveProperty('screeningOutcome')
  })

  it('leaves a held file that is only filed held', () => {
    const row = declared({ filename: 'EG.dwg', screeningOutcome: 'quarantined' })
    expect(changeOf(row, filesDocument('doc-1', { state: 'kept' }))).not.toHaveProperty('screeningOutcome')
  })

  it('keeps a held document held when it is read again with the screening off: no verdict lifts a hold', () => {
    const change = changeOf(declared({ screeningOutcome: 'quarantined' }), filesDocument('doc-1', searchable({ screened: 'unchecked' })))

    expect(change).toMatchObject({ status: 'completed', judged: { judgedHash: JUDGED, passed: false } })
    expect(change).not.toHaveProperty('screeningOutcome')
  })

  it.each([{ state: 'queued' }, { state: 'reading' }, searchable({ screened: 'clean' }), { state: 'failed', reason: 'crashed', read_again: true }] as const)(
    'leaves a quarantined row where it is when the service says $state: a release or a re-screen moves it first',
    (state) => {
      const quarantined = declared({ status: 'quarantined', screeningOutcome: 'quarantined' })

      expect(changeOf(quarantined, filesDocument('doc-1', state, { reading: SCREENED }))).toBeNull()
      expect(changeOf(quarantined, filesDocument('doc-1', held()))).toMatchObject({ status: 'quarantined' })
    },
  )

  it('lifts a hold when a screened reading passes', () => {
    const change = changeOf(
      declared({ screeningOutcome: 'quarantined' }),
      filesDocument('doc-1', searchable({ screened: 'clean' }), { reading: SCREENED }),
    )

    expect(change).toMatchObject({ status: 'completed', screeningOutcome: 'clean', judged: { judgedHash: JUDGED, passed: true } })
  })

  it('holds a document the screening stopped, as quarantined with its verdict', () => {
    const change = changeOf(declared(), filesDocument('doc-1', held()))

    expect(change).toMatchObject({
      status: 'quarantined',
      screeningOutcome: 'quarantined',
      failure: { category: 'quarantined', retryable: false },
      judged: { judgedHash: JUDGED, passed: false },
      quarantine: {
        checked: 'full',
        after_transcription: false,
        reasons: [{ kind: 'term', term: 'Lohnzettel', count: 1, pages: [1], pages_truncated: false }],
      },
    })
  })

  it.each([
    ['encrypted', 'deterministic'],
    ['unsupported', 'deterministic'],
    ['bytes_missing', 'transient'],
    ['refused', 'configuration'],
    ['crashed', 'transient'],
    ['gave_up', 'transient'],
  ] as const)('fails a document the service could not read (%s) with the reason it sent', (reason, category) => {
    const change = changeOf(declared(), filesDocument('doc-1', { state: 'failed', reason, read_again: false }))

    expect(change).toMatchObject({ status: 'failed', errorMessage: reason, failure: { category } })
  })

  it.each([true, false])('lets the service decide whether a failed document may be read again (%s)', (readAgain) => {
    const change = changeOf(declared(), filesDocument('doc-1', { state: 'failed', reason: 'unreadable', read_again: readAgain }))

    expect(change?.failure.retryable).toBe(readAgain)
  })

  it('shows a queued or waiting document as pending, and one being read as processing', () => {
    expect(changeOf(declared(), filesDocument('doc-1', { state: 'queued' }))?.status).toBe('pending')
    expect(
      changeOf(declared(), filesDocument('doc-1', { state: 'waiting', reason: 'provider_busy', retry_at: '2026-12-01T00:00:00Z' }))?.status
    ).toBe('pending')
    expect(changeOf(declared(), filesDocument('doc-1', { state: 'reading' }))?.status).toBe('processing')
  })

  it('keeps a document it was told to keep stored, and a cancelled one cancelled', () => {
    expect(changeOf(declared(), filesDocument('doc-1', { state: 'kept' }))?.status).toBe('stored')
    expect(changeOf(declared({ status: 'cancelled' }), filesDocument('doc-1', { state: 'kept' }))?.status).toBe('cancelled')
    expect(changeOf(declared(), filesDocument('doc-1', searchable(), { wanted: 'kept' }))).toMatchObject({ status: 'stored' })
    expect(changeOf(declared(), filesDocument('doc-1', { state: 'queued' }, { wanted: 'kept' }))?.status).toBe('stored')
  })

  it('leaves a completed document completed while the service only places the file it already read', () => {
    const read = declared({ status: 'completed' }, { filesRead: { file: FILE_ID, round: 0 } })

    expect(changeOf(read, filesDocument('doc-1', { state: 'queued' }))?.status).toBe('completed')
    expect(changeOf(read, filesDocument('doc-1', { state: 'queued' }, { round: 1 }))?.status).toBe('pending')
  })
})

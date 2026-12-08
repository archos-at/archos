/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { canRetry, canRetryRow, contentHashChanged, parseIngestFailureCategory, type RetryFacts } from './retry-policy'

const failed = (facts: Omit<RetryFacts, 'status'>): RetryFacts => ({ status: 'failed', ...facts })

describe('canRetry', () => {
  it('says nothing about a row that did not fail', () => {
    for (const status of ['completed', 'uploaded', 'processing', 'quarantined']) {
      expect(canRetry({ status, ingestFailureCategory: 'deterministic', ingestRetryable: false }, false)).toBe(true)
    }
  })

  it('reads a failure again when the file service said it may', () => {
    expect(canRetry(failed({ ingestFailureCategory: 'transient', ingestRetryable: true }), false)).toBe(true)
    expect(canRetry(failed({ ingestFailureCategory: 'deterministic', ingestRetryable: true }), false)).toBe(true)
  })

  it('refuses a failure the file service said would fail the same way', () => {
    expect(canRetry(failed({ ingestFailureCategory: 'deterministic', ingestRetryable: false }), false)).toBe(false)
  })

  it('reads such a failure again once the bytes changed', () => {
    expect(canRetry(failed({ ingestFailureCategory: 'deterministic', ingestRetryable: false }), true)).toBe(true)
  })

  it('never re-reads a held file: a reviewer decides', () => {
    expect(canRetry(failed({ ingestFailureCategory: 'quarantined', ingestRetryable: true }), true)).toBe(false)
  })

  it('reads a failure of the web app itself again', () => {
    expect(canRetry(failed({}), false)).toBe(true)
  })
})

describe('contentHashChanged', () => {
  it('needs both digests to say changed', () => {
    expect(contentHashChanged({ contentHash: 'b', metadata: { ingestContentHash: 'a' } })).toBe(true)
    expect(contentHashChanged({ contentHash: 'a', metadata: { ingestContentHash: 'a' } })).toBe(false)
    expect(contentHashChanged({ contentHash: null, metadata: { ingestContentHash: 'a' } })).toBe(false)
    expect(contentHashChanged({ contentHash: 'b', metadata: null })).toBe(false)
  })
})

describe('canRetryRow', () => {
  it('decides with the bytes the row holds', () => {
    const row = { status: 'failed', ingestFailureCategory: 'deterministic', ingestRetryable: false }
    expect(canRetryRow(row)).toBe(false)
    expect(canRetryRow({ ...row, contentHash: 'b', metadata: { ingestContentHash: 'a' } })).toBe(true)
  })
})

describe('parseIngestFailureCategory', () => {
  it('keeps the five known categories and nothing else', () => {
    expect(parseIngestFailureCategory('transient')).toBe('transient')
    expect(parseIngestFailureCategory('TRANSIENT')).toBeNull()
    expect(parseIngestFailureCategory(3)).toBeNull()
  })
})

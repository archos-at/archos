/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const written: Record<string, unknown>[] = []
vi.mock('@/lib/db', () => ({
  getDb: () => ({
    update: () => ({
      set: (values: Record<string, unknown>) => {
        written.push(values)
        return { where: () => ({ returning: async () => [] }) }
      },
    }),
  }),
}))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/analytics/ingest-events', () => ({ announceIngestFailed: vi.fn() }))
vi.mock('../shelf', () => ({ documentShelf: vi.fn() }))
vi.mock('../shelf-live', () => ({ publishShelfChanged: vi.fn() }))

import { READING_FAILURES } from '../reading-failure'
import { INGEST_FAILURE_CATEGORIES } from '../retry-policy'
import { markDocumentIngestFailed } from './failing'

async function writtenFor(reason: (typeof READING_FAILURES)[number]): Promise<Record<string, unknown>> {
  await markDocumentIngestFailed('doc-1', 'org-1', reason, 'declaration')
  return written.at(-1)!
}

describe('markDocumentIngestFailed', () => {
  beforeEach(() => {
    written.length = 0
  })

  it.each(READING_FAILURES)('stores %s with a failure category and whether a read again can help', async (reason) => {
    const row = await writtenFor(reason)
    expect(row.errorMessage).toBe(reason)
    expect(INGEST_FAILURE_CATEGORIES).toContain(row.ingestFailureCategory)
    expect(row.ingestFailureCategory).not.toBe('quarantined')
    expect(typeof row.ingestRetryable).toBe('boolean')
  })

  it("reads again what the file service's read_again reads again, and nothing it refuses", async () => {
    expect(await writtenFor('encrypted')).toMatchObject({ ingestFailureCategory: 'deterministic', ingestRetryable: false })
    expect(await writtenFor('unreadable')).toMatchObject({ ingestFailureCategory: 'deterministic', ingestRetryable: false })
    expect(await writtenFor('unsupported')).toMatchObject({ ingestFailureCategory: 'deterministic', ingestRetryable: false })
    expect(await writtenFor('gave_up')).toMatchObject({ ingestFailureCategory: 'transient', ingestRetryable: true })
  })

  it("keeps a refused declaration and a failed extraction open to a retry, each under what its reason can say", async () => {
    expect(await writtenFor('refused')).toMatchObject({ ingestFailureCategory: 'configuration', ingestRetryable: true })
    expect(await writtenFor('extraction_failed')).toMatchObject({ ingestFailureCategory: 'unknown', ingestRetryable: true })
    expect(await writtenFor('dispatch_failed')).toMatchObject({ ingestFailureCategory: 'transient', ingestRetryable: true })
    expect(await writtenFor('allowance_spent')).toMatchObject({ ingestFailureCategory: 'configuration', ingestRetryable: true })
  })
})

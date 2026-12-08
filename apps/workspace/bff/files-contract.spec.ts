// @disk-inputs: tests/fixtures/files-changed.json
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FILES_ROUTES, filesChangedSchema } from './files-contract.generated'

const written: unknown = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/files-changed.json'), 'utf8'))

describe('the file service contract', () => {
  it('reads a document in every state exactly as the service writes it, dropping no key', () => {
    const read = filesChangedSchema.parse(written)

    expect(read).toEqual(written)
    expect(read.documents.map((document) => document.state)).toEqual([
      'queued',
      'reading',
      'searchable',
      'searchable',
      'kept',
      'held',
      'waiting',
      'failed',
      'failed',
      'waiting',
      'failed',
      'forgotten',
    ])
    expect(read.documents.slice(-3, -1).map((document) => ('reason' in document ? document.reason : null))).toEqual([
      'database_unreachable',
      'gave_up',
    ])
  })

  it('refuses a document whose reading names no screening', () => {
    const { documents } = filesChangedSchema.parse(written)
    const { screening: _, ...unscreened } = documents[0].reading

    expect(filesChangedSchema.safeParse({ documents: [{ ...documents[0], reading: unscreened }] }).success).toBe(false)
  })

  it('names every route by the operation the service gives it', () => {
    expect(FILES_ROUTES.declare).toEqual({ method: 'PUT', path: '/v1/documents/{id}' })
    expect(Object.keys(FILES_ROUTES)).toHaveLength(18)
  })
})

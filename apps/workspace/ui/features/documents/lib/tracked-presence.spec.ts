// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { TrackedFile } from '../types'
import { isPresentInSession, staleEntriesFor } from './tracked-presence'

const tracked = (id: string, fileName: string, status: TrackedFile['status']) =>
  ({ id, fileName, status, fileSize: 1, collectionName: 'c' }) as TrackedFile

describe('which tracked chat files block adding the same name again', () => {
  it('a file that failed, was cancelled or is being deleted never reached the agent, so it does not count', () => {
    expect(isPresentInSession({ status: 'failed' })).toBe(false)
    expect(isPresentInSession({ status: 'canceled' })).toBe(false)
    expect(isPresentInSession({ status: 'deleting' })).toBe(false)
  })

  it('a file on its way or ready counts', () => {
    for (const status of ['uploading', 'stored', 'ingesting', 'success', 'held'] as const) {
      expect(isPresentInSession({ status })).toBe(true)
    }
  })

  it('names the stale entries a retry replaces, and only those', () => {
    const entries = [
      tracked('a', 'Bescheid.pdf', 'failed'),
      tracked('b', 'Bescheid.pdf', 'canceled'),
      tracked('c', 'Plan.pdf', 'failed'),
      tracked('d', 'Bescheid.pdf', 'success'),
    ]
    expect(staleEntriesFor([new File(['x'], 'Bescheid.pdf')], entries)).toEqual(['a', 'b'])
  })
})

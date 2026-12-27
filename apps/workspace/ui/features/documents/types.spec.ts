// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { trackedFileToFileItem, type TrackedFile, type TrackedFileStatus } from './types'

const tracked = (status: TrackedFileStatus): TrackedFile => ({ id: 't-1', fileName: 'Plan.pdf', fileSize: 1, status, progress: 0 })

describe('trackedFileToFileItem', () => {
  it.each([
    ['success', 'completed'],
    ['ingesting', 'ingesting'],
    ['uploading', 'uploading'],
    ['failed', 'failed'],
    ['held', 'quarantined'],
    ['stored', 'stored'],
    ['canceled', 'cancelled'],
  ] as const)('shows a tracked %s file with the status %s the badge knows', (status, shown) => {
    expect(trackedFileToFileItem(tracked(status)).status).toBe(shown)
  })
})

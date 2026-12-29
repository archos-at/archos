/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { contentHashOf } from '@/lib/storage/admission'
import { stateOf, type Held } from './standing'

const day = (date: number) => new Date(Date.UTC(2026, 11, date))
const COPIED = { size: 100, modifiedAt: day(1), sha256: 'copied' }
const held = (...contents: [sha256: string, size: number, came: number][]): Held[] =>
  contents.map(([sha256, fileSize, came]) => ({ documentId: 'd1', contentHash: contentHashOf(sha256), fileSize, createdAt: day(came), publishedAt: null }))
const FIRST = held(['copied', 100, 2])
const LATER = held(['copied', 100, 2], ['own', 120, 10])

const state = (own: string | null, before: readonly Held[], sha256: string | null, modified: number, size = 130) =>
  stateOf({ kept: COPIED, document: { contentHash: own && contentHashOf(own) }, held: before }, { size, modified: day(modified), sha256 })

describe('how a file on the office’s server stands to its copy in the project', () => {
  it.each([
    ['the copy itself, whatever its date', 'copied', FIRST, 'copied', 20, 'same'],
    ['other content with a later date', 'copied', FIRST, 'other', 5, 'newer'],
    ['other content with an older date', 'copied', FIRST, 'other', 0, 'differs'],
    ['other content with the same date', 'copied', FIRST, 'other', 1, 'differs'],
    ['what was copied, while the project went on', 'own', LATER, 'copied', 1, 'behind'],
    ['what was copied, put back today', 'own', LATER, 'copied', 20, 'behind'],
    ['other content from before the project went on', 'own', LATER, 'other', 5, 'differs'],
    ['other content from after the project went on', 'own', LATER, 'other', 12, 'newer'],
    ['a state the server went back to after the project had taken a later one', 'copied', held(['before', 90, 1], ['copied', 100, 2]), 'before', 20, 'differs'],
    ['a state the project went back from', 'own', held(['own', 120, 1], ['copied', 100, 2], ['own', 120, 10]), 'copied', 1, 'differs'],
    ['other content, where nobody knows since when the project has its own', 'own', FIRST, 'other', 20, 'differs'],
    ['anything, for a document without a fingerprint', null, FIRST, 'copied', 1, null],
  ] as const)('%s', (_, own, before, sha256, modified, expected) => {
    expect(state(own, before, sha256, modified)).toBe(expected)
  })

  it('goes by size alone only where the document never had that size', () => {
    expect(state('copied', FIRST, null, 5)).toBe('newer')
    expect(state('copied', FIRST, null, 0)).toBe('differs')
    expect(state('copied', FIRST, null, 5, 100)).toBeNull()
    expect(state('own', LATER, null, 12, 120)).toBeNull()
    expect(state('own', LATER, null, 1, 100)).toBe('behind')
    expect(state('copied', FIRST, null, 1, 100)).toBe('same')
  })
})

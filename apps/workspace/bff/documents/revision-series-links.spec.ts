/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { CollectionDocument } from './revision-link-names'
import type { NewerRead, RevisionLinkNames } from './revision-links'
import { collectionRevisions } from './revision-series-links'

const NONE: RevisionLinkNames = { supersededBy: null, supersedes: [], suggestion: null, change: null }
const read = (by: string, doubts: NewerRead['doubts'] = []): Partial<RevisionLinkNames> => ({ newer: { by, basis: 'title_block', reason: '', doubts } })
const documents = (of: Record<string, Partial<RevisionLinkNames>>): CollectionDocument[] =>
  Object.entries(of).map(([id, own]) => ({ id, filename: `${id}.pdf`, names: { ...NONE, ...own }, facts: null }))

describe('how the documents of a collection follow each other', () => {
  it('keeps one sheet together over confirmed and open links, newest first', () => {
    const revisions = collectionRevisions(documents({ a: read('b'), c: {}, b: { supersededBy: 'c' } }))
    expect(revisions.sheetOf('a')).toMatchObject({ newestFirst: ['c', 'b', 'a'], open: [{ newerId: 'b', olderId: 'a' }] })
    expect(revisions.sheetOf('c')).toBe(revisions.sheetOf('a'))
  })

  it('stands two older states beside each other under the one that replaced both', () => {
    const revisions = collectionRevisions(documents({ a: { supersededBy: 'c' }, b: read('c'), c: {} }))
    expect(revisions.sheetOf('b')).toMatchObject({ newestFirst: ['c', 'a', 'b'], open: [{ newerId: 'c', olderId: 'b' }] })
  })

  it('resolves a link that names the newer file only by its name', () => {
    expect(collectionRevisions(documents({ a: { supersededBy: 'b.pdf' }, b: {} })).newestOf('a')).toEqual([
      { id: 'b', confirmed: true, doubted: false },
    ])
  })

  it('never makes a doubted pair part of a sheet', () => {
    const revisions = collectionRevisions(documents({ a: read('b', ['title']), b: read('c'), c: {} }))
    expect(revisions.sheetOf('a')).toBeNull()
    expect(revisions.newestOf('a')).toEqual([{ id: 'b', confirmed: false, doubted: true }])
    expect(revisions.doubtedOf('b')).toMatchObject([{ newerId: 'b', olderId: 'a', doubts: ['title'] }])
  })

  it('reads the suggestion of the newer document where the older one carries none', () => {
    const suggestion = { of: 'a', confidence: 0.8, reason: 'x', basis: 'content' as const }
    expect(collectionRevisions(documents({ a: {}, b: { suggestion } })).doubtedOf('a')).toMatchObject([{ newerId: 'b', doubts: ['reading'] }])
  })

  it('is worked out once for one listing', () => {
    const listing = documents({ a: read('b'), b: {} })
    expect(collectionRevisions(listing)).toBe(collectionRevisions(listing))
  })

  it('ends on links that go round in a circle', () => {
    const revisions = collectionRevisions(documents({ a: { supersededBy: 'b' }, b: { supersededBy: 'a' } }))
    expect(revisions.newestOf('a')).toEqual([{ id: 'b', confirmed: true, doubted: false }])
    expect(revisions.sheetOf('a')?.newestFirst).toHaveLength(2)
  })
})

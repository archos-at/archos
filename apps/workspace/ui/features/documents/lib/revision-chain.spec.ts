// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { FileItem } from '../file-types'
import type { RevisionLinks, RevisionRef } from '@/lib/documents/revision-links'
import { EMPTY_REVISION_LINKS } from '@/lib/documents/revision-links'
import { revisionCount, withoutOlderRevisions } from './revision-chain'

const file = (id: string, revision: RevisionLinks | null = null): FileItem =>
  ({
    id,
    filename: `${id}.pdf`,
    displayName: null,
    fileSize: 1,
    contentType: 'application/pdf',
    status: 'completed',
    folderId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
    revision,
  }) as FileItem

const ref = (id: string): RevisionRef => ({ id, filename: `${id}.pdf` })

const olderThan = (newer: string): RevisionLinks => ({ ...EMPTY_REVISION_LINKS, supersededBy: ref(newer) })

describe('withoutOlderRevisions', () => {
  const chain = [
    file('v1', olderThan('v2')),
    file('v2', { ...EMPTY_REVISION_LINKS, supersedes: [ref('v1')], supersededBy: ref('v3') }),
    file('v3', { ...EMPTY_REVISION_LINKS, supersedes: [ref('v2')] }),
    file('plain'),
  ]

  test('leaves out every older Fassung whose newer one is listed', () => {
    expect(withoutOlderRevisions(chain, false).map((f) => f.id)).toEqual(['v3', 'plain'])
  })

  test('keeps an older Fassung whose newer one is not in the listing', () => {
    const withoutNewest = chain.filter((f) => f.id !== 'v3')
    expect(withoutOlderRevisions(withoutNewest, false).map((f) => f.id)).toEqual(['v2', 'plain'])
  })

  test('returns the input itself when older Fassungen are asked for', () => {
    expect(withoutOlderRevisions(chain, true)).toBe(chain)
  })
})

describe('revisionCount', () => {
  test('counts the whole history, the document itself included', () => {
    const history = [
      { ...ref('v1'), createdAt: null, changeSummary: null },
      { ...ref('v2'), createdAt: null, changeSummary: null },
    ]
    expect(revisionCount(file('v3', { ...EMPTY_REVISION_LINKS, supersedes: [ref('v2')], history }))).toBe(3)
  })

  test('falls back to the direct links when a surface carries no history', () => {
    expect(revisionCount(file('v3', { ...EMPTY_REVISION_LINKS, supersedes: [ref('v1'), ref('v2')] }))).toBe(3)
  })

  test('prefers the history over the direct links when both are there', () => {
    const history = [{ ...ref('v1'), createdAt: null, changeSummary: null }]
    expect(revisionCount(file('v3', { ...EMPTY_REVISION_LINKS, supersedes: [ref('v2'), ref('v1')], history }))).toBe(2)
  })

  test('is one for a document with no Fassung at all', () => {
    expect(revisionCount(file('solo'))).toBe(1)
    expect(revisionCount(file('solo', EMPTY_REVISION_LINKS))).toBe(1)
  })
})

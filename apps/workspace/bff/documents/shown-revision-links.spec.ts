/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { memberReader } from './document-reader'
import type { RevisionLinkNames, RevisionLinks } from './revision-links'
import type { RevisionLinksSubject } from './revision-links-loader'

vi.mock('@/lib/authz/folder-access', () => ({ getHiddenFolderIds: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn() }))
vi.mock('./revision-link-names', () => ({
  readRevisionLinkNames: vi.fn(),
  refreshRevisionLinkNames: vi.fn(),
  catchUpWithReading: vi.fn(),
  readCollectionDocuments: vi.fn(),
}))
vi.mock('./repository', () => ({ findRevisionCounterparts: vi.fn() }))

import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { projectShelf } from './shelf'
import { loadShownRevisionLinks, withNewestRevision } from './shown-revision-links'
import { readCollectionDocuments, readRevisionLinkNames } from './revision-link-names'
import { findRevisionCounterparts } from './repository'

const session = { userId: 'user-1', organizationId: 'org-1' } as AuthorizedSession
const reader = memberReader('user-1')

const subject = (overrides: Partial<RevisionLinksSubject> = {}): RevisionLinksSubject => ({
  id: 'doc-b',
  filename: 'Grundriss_B.pdf',
  collectionName: 'proj_abc',
  authoredBy: 'user',
  authoredByProducer: null,
  publishedVersionId: null,
  ...overrides,
})

const names = (overrides: Partial<RevisionLinkNames> = {}): RevisionLinkNames => ({
  supersededBy: null,
  supersedes: [],
  suggestion: null,
  change: null,
  ...overrides,
})

describe('the newest state of a sheet', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getHiddenFolderIds).mockResolvedValue([])
  })

  const row = (id: string, folderId: string | null = null) => ({ id, filename: `${id}.pdf`, projectId: 'p1', folderId, createdAt: null })
  const read = (by: string, doubts: NonNullable<RevisionLinkNames['newer']>['doubts'] = []) =>
    names({ newer: { by, basis: 'title_block', reason: '', doubts } })
  const collection = (of: Record<string, RevisionLinkNames | null>) => {
    vi.mocked(readRevisionLinkNames).mockImplementation(async (ref) => of[ref.documentId ?? ''] ?? null)
    vi.mocked(readCollectionDocuments).mockResolvedValue(
      Object.entries(of).map(([id, own]) => ({ id, filename: `${id}.pdf`, names: own, facts: { revision: id.toUpperCase() } })),
    )
  }
  const newestOfA = async () => (await loadShownRevisionLinks(session, [subject({ id: 'a', filename: 'a.pdf' })], reader)).get('a')?.newest

  it('is the end of the chain, open while nobody confirmed it', async () => {
    collection({ a: read('b'), b: read('c'), c: null })
    vi.mocked(findRevisionCounterparts).mockResolvedValue([row('b'), row('c')])
    expect(await newestOfA()).toEqual({ id: 'c', filename: 'c.pdf', index: 'C', standing: 'open', steps: 2 })
  })

  it('is confirmed as far as people linked it', async () => {
    collection({ a: names({ supersededBy: 'b' }), b: names({ supersededBy: 'c' }), c: null })
    vi.mocked(findRevisionCounterparts).mockResolvedValue([row('b'), row('c')])
    expect(await newestOfA()).toMatchObject({ id: 'c', standing: 'confirmed' })
  })

  it('is unclear where what was read clashes', async () => {
    collection({ a: read('b', ['title']), b: null })
    vi.mocked(findRevisionCounterparts).mockResolvedValue([row('b')])
    expect(await newestOfA()).toMatchObject({ id: 'b', standing: 'unclear' })
  })

  it('says nothing of a state in a folder the reader cannot see', async () => {
    collection({ a: read('b'), b: read('c'), c: null })
    vi.mocked(findRevisionCounterparts).mockResolvedValue([row('b'), row('c', 'closed')])
    vi.mocked(getHiddenFolderIds).mockResolvedValue(['closed'])
    expect(await newestOfA()).toEqual({ id: 'b', filename: 'b.pdf', index: 'B', standing: 'open', steps: 1 })

    collection({ a: read('c'), c: null })
    expect(await newestOfA()).toBeUndefined()
  })

  it('is joined to the rows of a listing, and leaves the others as they were', async () => {
    vi.mocked(shelfReaderFor).mockResolvedValue(reader)
    collection({ a: read('b'), b: null })
    vi.mocked(findRevisionCounterparts).mockResolvedValue([row('b')])
    const listed = ['a', 'b'].map((id) => ({ id, collectionName: 'proj_abc', authoredBy: 'user', revision: null as RevisionLinks | null }))
    const [a, b] = await withNewestRevision(session, projectShelf('p1'), listed)
    expect(a.revision?.newest).toMatchObject({ id: 'b', standing: 'open' })
    expect(b).toBe(listed[1])
  })
})

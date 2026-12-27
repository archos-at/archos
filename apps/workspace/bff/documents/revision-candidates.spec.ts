/**
 * @vitest-environment node
 *
 * What the dropped names continue on a shelf (ADR-0099): the grammar decides
 * which documents belong to a series, the database only narrows, and a
 * document a person already replaced is not what a new file continues.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { RevisionLinkNames } from './revision-links'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/authz/folder-access', () => ({ getProjectFolderAccess: vi.fn() }))
vi.mock('./shelf-collection', () => ({ shelfCollectionName: vi.fn().mockResolvedValue('proj_abc') }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({
  shelfReaderFor: vi.fn().mockResolvedValue({ kind: 'member', userId: 'user-1' }),
}))
vi.mock('./revision-candidates-repository', () => ({ findRevisionSeriesRows: vi.fn() }))
vi.mock('./revision-link-names', () => ({ readRevisionLinkNames: vi.fn() }))

import { requireProjectAccess } from '@/lib/authz/projects'
import { getProjectFolderAccess } from '@/lib/authz/folder-access'
import { computeFolderAccess, restrictedCollectionName } from '@/lib/authz/folder-access-rule'
import { findRevisionSeriesRows, type RevisionSeriesRow } from './revision-candidates-repository'
import { revisionCandidatesOnShelf, probeProjectRevisionCandidates } from './revision-candidates'
import { readRevisionLinkNames } from './revision-link-names'

const session = { userId: 'user-1', organizationId: 'org-1' } as AuthorizedSession
const reader = { kind: 'member', userId: 'user-1' } as const

const row = (id: string, filename: string, createdAt = '2026-07-02T10:00:00Z'): RevisionSeriesRow => ({
  id,
  filename,
  displayName: null,
  folderId: null,
  createdAt: new Date(createdAt),
  collectionName: 'proj_abc',
  authoredBy: 'user',
  authoredByProducer: null,
  publishedVersionId: null,
})

const names = (overrides: Partial<RevisionLinkNames> = {}): RevisionLinkNames => ({
  supersededBy: null,
  supersedes: [],
  suggestion: null,
  change: null,
  ...overrides,
})

const ask = (dropped: string[]) =>
  revisionCandidatesOnShelf({ kind: 'project', projectId: 'p1' }, 'org-1', dropped, { reader })

beforeEach(() => {
  vi.mocked(findRevisionSeriesRows).mockReset().mockResolvedValue([])
  vi.mocked(readRevisionLinkNames).mockReset().mockResolvedValue(null)
})

describe('revisionCandidatesOnShelf', () => {
  it('offers the one current document of the series a newer name continues, unambiguously', async () => {
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([row('b', 'EG_Grundriss_Index_B_2026-07-02.pdf')])

    await expect(ask(['EG_Grundriss_Index_C_2026-08-14.pdf'])).resolves.toEqual([
      {
        name: 'EG_Grundriss_Index_C_2026-08-14.pdf',
        candidates: [
          {
            id: 'b',
            filename: 'EG_Grundriss_Index_B_2026-07-02.pdf',
            displayName: null,
            label: 'Index B · 02.07.2026',
          },
        ],
        newer: true,
        higherIndex: true,
        unambiguous: true,
      },
    ])
  })

  it('narrows the shelf by the series’ longest plain word, and asks nothing for names without a series', async () => {
    await ask(['EG_Grundriss_Index_C.pdf', 'Baubeschreibung.pdf', 'Notiz.txt'])

    expect(findRevisionSeriesRows).toHaveBeenCalledTimes(1)
    expect(findRevisionSeriesRows).toHaveBeenCalledWith(
      { kind: 'project', projectId: 'p1' },
      'org-1',
      ['grundriss'],
      { reader },
    )
  })

  it('does not even look at the shelf when no name reads as part of a series', async () => {
    await expect(ask(['Baubeschreibung.pdf', 'Vertrag.pdf'])).resolves.toEqual([])
    expect(findRevisionSeriesRows).not.toHaveBeenCalled()
  })

  it('leaves out a document a person already replaced, and offers the one that replaced it', async () => {
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([
      row('a', 'EG_Grundriss_Index_A.pdf'),
      row('b', 'EG_Grundriss_Index_B.pdf'),
    ])
    vi.mocked(readRevisionLinkNames).mockImplementation(async (ref) =>
      ref.filename === 'EG_Grundriss_Index_A.pdf' ? names({ supersededBy: 'EG_Grundriss_Index_B.pdf' }) : null,
    )

    const [offer] = await ask(['EG_Grundriss_Index_C.pdf'])

    expect(offer.candidates.map((candidate) => candidate.id)).toEqual(['b'])
    expect(offer.unambiguous).toBe(true)
  })

  it('answers each dropped name of a series, and each series on its own', async () => {
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([
      row('b', 'EG_Grundriss_Index_B.pdf'),
      row('s', 'Schnitt_AA_Index_1.pdf'),
    ])

    const offers = await ask(['EG_Grundriss_Index_C.pdf', 'EG_Grundriss_Index_D.pdf', 'Schnitt_AA_Index_2.pdf'])

    expect(offers.map((offer) => [offer.name, offer.candidates[0].id])).toEqual([
      ['EG_Grundriss_Index_C.pdf', 'b'],
      ['EG_Grundriss_Index_D.pdf', 'b'],
      ['Schnitt_AA_Index_2.pdf', 's'],
    ])
  })

  it('offers every sheet of a plan set its predecessor, however many are dropped at once', async () => {
    const letters = [...'abcdefghijklmnop']
    const sheets = letters.flatMap((first) => letters.map((second) => `Geschoss${first}${second}`))
    vi.mocked(findRevisionSeriesRows).mockImplementation(async (_shelf, _organizationId, words) =>
      sheets.filter((sheet) => words.includes(sheet.toLowerCase())).map((sheet) => row(sheet, `${sheet}_Index_B.pdf`)),
    )

    const offers = await ask(sheets.map((sheet) => `${sheet}_Index_C.pdf`))

    expect(offers.map((offer) => offer.candidates[0].id)).toEqual(sheets)
  })
})

describe('a name that differs by its date only', () => {
  it('is offered to the dialog and to the agent, never as the unambiguous successor', async () => {
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([row('july', 'Protokoll_2026-07-08.pdf')])

    const [offer] = await ask(['Protokoll_2026-08-12.pdf'])
    expect(offer).toMatchObject({ newer: true, higherIndex: false, unambiguous: false })
    expect(offer.candidates.map((candidate) => candidate.id)).toEqual(['july'])
  })
})

describe('probeProjectRevisionCandidates', () => {
  const SECRET = '5ec7e700-0000-4000-8000-000000000001'
  const HIDDEN = '41dde400-0000-4000-8000-000000000002'
  const secretCollection = restrictedCollectionName('proj_abc', SECRET)

  beforeEach(() => {
    vi.mocked(getProjectFolderAccess).mockResolvedValue(
      computeFolderAccess(
        [
          { id: SECRET, parentId: null, accessMode: 'custom', everyoneReads: false },
          { id: HIDDEN, parentId: null, accessMode: 'custom', everyoneReads: false },
        ],
        { levels: { [SECRET]: 'write' }, seesEverything: false },
        'proj_abc',
      ),
    )
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([
      row('open', 'EG_Grundriss_Index_B.pdf'),
      { ...row('secret', 'EG_Grundriss_Index_A.pdf'), folderId: SECRET, collectionName: secretCollection },
    ])
  })

  it('asks for project:view like the name probe, and reads as the caller does: hidden folders out', async () => {
    await probeProjectRevisionCandidates(session, 'p1', ['EG_Grundriss_Index_C.pdf'])

    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'p1', 'project:view')
    expect(getProjectFolderAccess).toHaveBeenCalledWith(session, 'p1', 'proj_abc')
    expect(findRevisionSeriesRows).toHaveBeenCalledWith(
      { kind: 'project', projectId: 'p1' },
      'org-1',
      ['grundriss'],
      { hiddenFolderIds: [HIDDEN], reader },
    )
  })

  it('offers a file landing at the root only documents of the project collection, never one in a restricted folder', async () => {
    const [offer] = await probeProjectRevisionCandidates(session, 'p1', ['EG_Grundriss_Index_C.pdf'], {
      'EG_Grundriss_Index_C.pdf': null,
    })

    expect(offer.candidates.map((candidate) => candidate.id)).toEqual(['open'])
    expect(offer.unambiguous).toBe(true)
  })

  it('offers a file landing in a restricted folder only the documents of that folder’s collection', async () => {
    const [offer] = await probeProjectRevisionCandidates(session, 'p1', ['EG_Grundriss_Index_C.pdf'], {
      'EG_Grundriss_Index_C.pdf': SECRET,
    })

    expect(offer.candidates.map((candidate) => candidate.id)).toEqual(['secret'])
  })

  it('offers nothing for a name the folder it lands in already holds: that is the next version of that document', async () => {
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([row('there', 'eg_grundriss_index_c.PDF'), row('open', 'EG_Grundriss_Index_B.pdf')])

    await expect(
      probeProjectRevisionCandidates(session, 'p1', ['EG_Grundriss_Index_C.pdf'], { 'EG_Grundriss_Index_C.pdf': null }),
    ).resolves.toEqual([])
  })

  it('reads the same name in another folder as another document, and offers the series it continues', async () => {
    const PLANS = 'a1a1a1a1-0000-4000-8000-000000000003'
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([
      { ...row('elsewhere', 'EG_Grundriss_Index_C.pdf'), folderId: PLANS },
      row('open', 'EG_Grundriss_Index_B.pdf'),
    ])

    const [offer] = await probeProjectRevisionCandidates(session, 'p1', ['EG_Grundriss_Index_C.pdf'], {
      'EG_Grundriss_Index_C.pdf': null,
    })

    expect(offer.candidates.map((candidate) => candidate.id)).toEqual(['open'])
  })

  it('reads a name it is not told about as landing at the root', async () => {
    const [offer] = await probeProjectRevisionCandidates(session, 'p1', ['EG_Grundriss_Index_C.pdf'])

    expect(offer.candidates.map((candidate) => candidate.id)).toEqual(['open'])
  })

  it('offers nothing when the collection the file goes to holds no document of its series', async () => {
    vi.mocked(findRevisionSeriesRows).mockResolvedValue([
      { ...row('secret', 'EG_Grundriss_Index_A.pdf'), folderId: SECRET, collectionName: secretCollection },
    ])

    await expect(
      probeProjectRevisionCandidates(session, 'p1', ['EG_Grundriss_Index_C.pdf'], { 'EG_Grundriss_Index_C.pdf': null }),
    ).resolves.toEqual([])
  })
})

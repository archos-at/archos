/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ForbiddenError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'
import type { RevisionLinks } from './revision-links'

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./revision-links-loader', () => ({ loadRevisionLinks: vi.fn() }))
vi.mock('./revision-notify', () => ({
  announceNewRevision: vi.fn().mockResolvedValue(undefined),
  announceChosenRevision: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn() }))
vi.mock('@/lib/search/refresh-rows', () => ({ refreshSearchRows: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./declare-changed', () => ({ declareOrLeaveToReconcile: vi.fn().mockResolvedValue(true) }))
vi.mock('./repository/lookup', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('./revision-link-names', () => ({
  readRevisionLinkNames: vi.fn().mockResolvedValue(null),
  refreshRevisionLinkNames: vi.fn().mockResolvedValue(true),
  markRevisionLinked: vi.fn(),
  markLikelyPredecessor: vi.fn(),
}))
vi.mock('@/lib/annotations/repository', () => ({ keepNumbersAboveReplaced: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./repository/person-facts', () => ({
  setSupersededBy: vi.fn().mockResolvedValue(undefined),
  forgetChosenRevision: vi.fn().mockResolvedValue(undefined),
  markChosenRevisionUnlinked: vi.fn().mockResolvedValue(undefined),
}))

import { keepNumbersAboveReplaced } from '@/lib/annotations/repository'
import { recordAuditEvent } from '@/lib/audit/service'
import { refreshSearchRows } from '@/lib/search/refresh-rows'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { getAccessibleDocument } from './access'
import { loadRevisionLinks } from './revision-links-loader'
import { announceChosenRevision, announceNewRevision } from './revision-notify'
import { finishChosenRevision, linkChosenRevision, setRevisionLink } from './revision-service'
import { declareOrLeaveToReconcile } from './declare-changed'
import { markLikelyPredecessor, markRevisionLinked, readRevisionLinkNames, refreshRevisionLinkNames } from './revision-link-names'
import { findDocumentInOrg } from './repository/lookup'
import { forgetChosenRevision, markChosenRevisionUnlinked, setSupersededBy } from './repository/person-facts'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'a@b.test' } as AuthorizedSession
const request = new Request('https://grid.test/api/documents/x/revision', { method: 'PUT' })

const doc = (overrides: Partial<Document>): Document =>
  ({
    id: 'doc-b',
    filename: 'Grundriss_B.pdf',
    collectionName: 'proj_abc',
    scope: 'project',
    projectId: 'p1',
    folderId: null,
    lifecycle: 'active',
    authoredBy: 'user',
    publishedVersionId: null,
    status: 'completed',
    screeningOutcome: 'clean',
    contentHash: 'h',
    screenedHash: 'h',
    createdBy: 'user-1',
    ...overrides,
  }) as Document

const NEWER = doc({ id: 'doc-b', filename: 'Grundriss_B.pdf' })
const OLDER = doc({ id: 'doc-a', filename: 'Grundriss_A.pdf' })

const mockFetch = vi.fn()

function documentsById(...docs: Document[]) {
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
    const found = docs.find((d) => d.id === id)
    if (!found) throw new NotFoundError()
    return found
  })
}

describe('setRevisionLink', () => {
  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ superseded_by: 'Grundriss_B.pdf' }), { status: 200 }))
    vi.mocked(getAccessibleDocument).mockReset()
    vi.mocked(loadRevisionLinks).mockReset()
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map())
    vi.mocked(shelfReaderFor).mockResolvedValue({ kind: 'member', userId: 'user-1' })
    vi.mocked(recordAuditEvent).mockClear()
    vi.mocked(announceNewRevision).mockReset()
    vi.mocked(announceNewRevision).mockResolvedValue(undefined)
    documentsById(NEWER, OLDER)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('links: asks for write access to both documents, tells the backend their ids beside their file names, audits, and reads the facts back fresh', async () => {
    const newerFacts: RevisionLinks = {
      supersededBy: null,
      supersedes: [{ id: 'doc-a', filename: 'Grundriss_A.pdf' }],
      suggestion: null,
      changeSummary: null,
    }
    const olderFacts: RevisionLinks = {
      supersededBy: { id: 'doc-b', filename: 'Grundriss_B.pdf' },
      supersedes: [],
      suggestion: null,
      changeSummary: null,
    }
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map([['doc-b', newerFacts], ['doc-a', olderFacts]]))

    const result = await setRevisionLink(session, 'doc-b', 'doc-a', true, request)

    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'doc-b', 'write')
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'doc-a', 'write')
    expect(mockFetch).toHaveBeenCalledWith(
      'http://backend:8000/v1/collections/proj_abc/revision',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ newer: 'Grundriss_B.pdf', older: 'Grundriss_A.pdf', newer_id: 'doc-b', older_id: 'doc-a', linked: true }),
      }),
    )
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.revision_changed',
        targetType: 'document',
        targetId: 'doc-b',
        metadata: { olderDocumentId: 'doc-a', linked: true, collectionName: 'proj_abc' },
      }),
    )
    expect(loadRevisionLinks).toHaveBeenCalledWith(session, [NEWER, OLDER], { kind: 'member', userId: 'user-1' }, { fresh: true })
    expect(result).toEqual({ id: 'doc-b', revision: newerFacts, older: { id: 'doc-a', revision: olderFacts } })
  })

  it.each([true, false])('rewrites the search rows of both documents once the link is stored (linked: %s)', async (linked) => {
    vi.mocked(refreshSearchRows).mockClear()

    await setRevisionLink(session, 'doc-b', 'doc-a', linked, request)

    expect(refreshSearchRows).toHaveBeenCalledWith('org-1', [NEWER, OLDER])
    expect(mockFetch.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(refreshSearchRows).mock.invocationCallOrder[0])
  })

  it('does not rewrite a search row when the backend refused the link', async () => {
    vi.mocked(refreshSearchRows).mockClear()
    mockFetch.mockResolvedValue(new Response('{}', { status: 409 }))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toThrow()
    expect(refreshSearchRows).not.toHaveBeenCalled()
  })

  it('announces a confirmed link to the people who follow the older document, with the first line of what changed', async () => {
    const newerFacts: RevisionLinks = {
      supersededBy: null,
      supersedes: [{ id: 'doc-a', filename: 'Grundriss_A.pdf' }],
      suggestion: null,
      changeSummary: { text: 'Wand verschoben.\nTür neu.', basis: { id: 'doc-a', filename: 'Grundriss_A.pdf' } },
    }
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map([['doc-b', newerFacts]]))

    await setRevisionLink(session, 'doc-b', 'doc-a', true, request)

    expect(announceNewRevision).toHaveBeenCalledTimes(1)
    expect(announceNewRevision).toHaveBeenCalledWith({
      organizationId: 'org-1',
      actorUserId: 'user-1',
      newerId: 'doc-b',
      olderId: 'doc-a',
      changeSummary: 'Wand verschoben.\nTür neu.',
    })
  })

  it.each([
    ['another document', { id: 'doc-z', filename: 'Grundriss_Z.pdf' }],
    ['the earlier upload under its own name', 'previous' as const],
  ])('sends no excerpt when the change summary was written against %s, not the older document', async (_label, basis) => {
    const newerFacts: RevisionLinks = {
      supersededBy: null,
      supersedes: [{ id: 'doc-a', filename: 'Grundriss_A.pdf' }],
      suggestion: null,
      changeSummary: { text: 'Archiv-Stand gelöscht.', basis },
    }
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map([['doc-b', newerFacts]]))

    await setRevisionLink(session, 'doc-b', 'doc-a', true, request)

    expect(announceNewRevision).toHaveBeenCalledWith(expect.objectContaining({ olderId: 'doc-a', changeSummary: null }))
  })

  it('tells the backend whose organization and person the confirmation runs for (BYOK, ZDR, spend)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'tok-1')

    await setRevisionLink(session, 'doc-b', 'doc-a', true, request)

    const headers = mockFetch.mock.calls[0][1].headers as Record<string, string>
    expect(headers['x-organization-id']).toBe('org-1')
    expect(headers['x-user-id']).toBe('user-1')
    expect(headers['x-internal-token']).toBe('tok-1')
    vi.unstubAllEnvs()
  })

  it('announces nothing when the link is taken back', async () => {
    await setRevisionLink(session, 'doc-b', 'doc-a', false, request)

    expect(announceNewRevision).not.toHaveBeenCalled()
  })

  it('announces nothing when the backend refuses the link', async () => {
    mockFetch.mockResolvedValue(new Response('{}', { status: 409 }))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toThrow()
    expect(announceNewRevision).not.toHaveBeenCalled()
  })

  it('names each of two same-named documents in different folders by its own id', async () => {
    const draft = doc({ id: 'doc-entwurf', filename: 'Plan.pdf', folderId: 'folder-entwurf' })
    const submission = doc({ id: 'doc-einreichung', filename: 'Plan.pdf', folderId: 'folder-einreichung' })
    documentsById(draft, submission)

    await setRevisionLink(session, 'doc-einreichung', 'doc-entwurf', true, request)

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({
      newer_id: 'doc-einreichung',
      older_id: 'doc-entwurf',
    })
  })

  it('unlinks with linked: false', async () => {
    await setRevisionLink(session, 'doc-b', 'doc-a', false, request)

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
      newer: 'Grundriss_B.pdf',
      older: 'Grundriss_A.pdf',
      newer_id: 'doc-b',
      older_id: 'doc-a',
      linked: false,
    })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ linked: false }) }),
    )
  })

  it('answers null facts when the link left nothing to say', async () => {
    const result = await setRevisionLink(session, 'doc-b', 'doc-a', false, request)

    expect(result).toEqual({ id: 'doc-b', revision: null, older: { id: 'doc-a', revision: null } })
  })

  it('lets the access check refuse: no write access is a 403 and nothing reaches the backend', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new ForbiddenError())

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toBeInstanceOf(ForbiddenError)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses when write access to the OLDER document is missing', async () => {
    vi.mocked(getAccessibleDocument).mockImplementation(async (_s, id) => {
      if (id === 'doc-a') throw new ForbiddenError()
      return NEWER
    })

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toBeInstanceOf(ForbiddenError)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('does not find a document the caller may not see', async () => {
    documentsById(NEWER)

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toBeInstanceOf(NotFoundError)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects two documents of different collections', async () => {
    documentsById(NEWER, doc({ id: 'doc-a', filename: 'Grundriss_A.pdf', collectionName: 'proj_restricted' }))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toMatchObject({
      status: 400,
      details: { reason: 'different_collection' },
    })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects a document linked to itself', async () => {
    await expect(setRevisionLink(session, 'doc-b', 'doc-b', true, request)).rejects.toMatchObject({
      status: 400,
      details: { reason: 'same_document' },
    })
    expect(getAccessibleDocument).not.toHaveBeenCalled()
  })

  it('does not find a held document (ADR-0086), even one the caller may read as its reviewer', async () => {
    documentsById(NEWER, doc({ id: 'doc-a', filename: 'Grundriss_A.pdf', screeningOutcome: 'quarantined', status: 'quarantined' }))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toBeInstanceOf(NotFoundError)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects an archived document', async () => {
    documentsById(NEWER, doc({ id: 'doc-a', filename: 'Grundriss_A.pdf', lifecycle: 'archived' }))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toMatchObject({
      status: 400,
      details: { reason: 'archived' },
    })
  })

  it('rejects a chat attachment', async () => {
    documentsById(doc({ id: 'doc-b', scope: 'session', projectId: null }), OLDER)

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toMatchObject({ status: 400 })
  })

  it('does not address a machine-authored row that owns nothing over there', async () => {
    documentsById(NEWER, doc({ id: 'doc-a', filename: 'bericht-2026-10-01.md', authoredBy: 'agent' }))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toBeInstanceOf(NotFoundError)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it.each([
    [404, 404],
    [400, 400],
    [409, 400],
    [500, 502],
  ])('maps a backend %i to %i and audits nothing', async (backend, mapped) => {
    mockFetch.mockResolvedValue(new Response('{}', { status: backend }))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toMatchObject({ status: mapped })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('counts a link a person makes, from where, and whether it was the suggested one', async () => {
    vi.mocked(markRevisionLinked).mockClear()
    vi.mocked(readRevisionLinkNames).mockResolvedValueOnce({
      supersededBy: null,
      supersedes: [],
      suggestion: { of: 'doc-a', confidence: 0.9, reason: 'Index B folgt auf A', basis: 'name' },
      change: null,
    })

    await setRevisionLink(session, 'doc-b', 'doc-a', true, request, 'plan')
    await setRevisionLink(session, 'doc-b', 'doc-a', true, request)
    await setRevisionLink(session, 'doc-b', 'doc-a', false, request)

    expect(vi.mocked(markRevisionLinked).mock.calls).toEqual([
      [session, 'doc-b', 'plan', true],
      [session, 'doc-b', 'details', false],
    ])
  })

  it('maps an unreachable backend to 502', async () => {
    mockFetch.mockRejectedValue(new Error('connect ECONNREFUSED'))

    await expect(setRevisionLink(session, 'doc-b', 'doc-a', true, request)).rejects.toMatchObject({ status: 502 })
  })
})

describe('the older Fassung in the index', () => {
  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
    mockFetch.mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }))
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map())
    vi.mocked(shelfReaderFor).mockResolvedValue({ kind: 'member', userId: 'user-1' })
    vi.mocked(setSupersededBy).mockClear()
    vi.mocked(declareOrLeaveToReconcile).mockClear()
    vi.mocked(keepNumbersAboveReplaced).mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('is marked replaced by the newer one and declared again when a person links them', async () => {
    documentsById(NEWER, OLDER)

    await setRevisionLink(session, 'doc-b', 'doc-a', true, request)

    expect(setSupersededBy).toHaveBeenCalledWith('org-1', 'doc-a', 'doc-b')
    expect(declareOrLeaveToReconcile).toHaveBeenCalledWith('org-1', ['doc-a'], 'Fassung link')
  })

  it('hands its highest Anmerkung number to the newer one as a floor, so a carried number stays free there', async () => {
    documentsById(NEWER, OLDER)

    await setRevisionLink(session, 'doc-b', 'doc-a', true, request)

    expect(keepNumbersAboveReplaced).toHaveBeenCalledWith('org-1', 'doc-a', 'doc-b')
  })

  it('answers again once a person lifts the link it was replaced by', async () => {
    documentsById(NEWER, doc({ id: 'doc-a', filename: 'Grundriss_A.pdf', metadata: { supersededBy: 'doc-b' } }))

    await setRevisionLink(session, 'doc-b', 'doc-a', false, request)

    expect(setSupersededBy).toHaveBeenCalledWith('org-1', 'doc-a', null)
    expect(declareOrLeaveToReconcile).toHaveBeenCalledWith('org-1', ['doc-a'], 'Fassung link')
    expect(keepNumbersAboveReplaced).not.toHaveBeenCalled()
  })

  it('stays replaced by another document when a person refuses a link to this one', async () => {
    documentsById(NEWER, doc({ id: 'doc-a', filename: 'Grundriss_A.pdf', metadata: { supersededBy: 'doc-x' } }))

    await setRevisionLink(session, 'doc-b', 'doc-a', false, request)

    expect(setSupersededBy).not.toHaveBeenCalled()
  })
})

describe('the Fassung chosen at the upload', () => {
  const chosen = (revisionOfId: string): Document =>
    doc({ id: 'doc-b', contentHash: 'h', metadata: { ingestContentHash: 'h', filingChoice: { revisionOfId } } })
  const OLDER_ID = '00000000-0000-4000-8000-00000000000a'
  const attempt = { last: false }
  const lastAttempt = { last: true }
  const notKnown = () => new Response(JSON.stringify({ detail: 'No document' }), { status: 404 })
  const timedOut = () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'))
  const rows =
    (...newers: Document[]) =>
    async (id: string) =>
      id === OLDER_ID ? doc({ id: OLDER_ID, filename: 'Grundriss_A.pdf' }) : ((newers.length > 1 ? newers.shift() : undefined) ?? newers[0])
  const unchosen = () => doc({ id: 'doc-b', metadata: { supersededBy: null } })

  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
    mockFetch.mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }))
    vi.mocked(setSupersededBy).mockClear()
    vi.mocked(forgetChosenRevision).mockClear()
    vi.mocked(markChosenRevisionUnlinked).mockClear()
    vi.mocked(announceChosenRevision).mockClear()
    vi.mocked(findDocumentInOrg).mockImplementation(rows(chosen(OLDER_ID)))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('is linked once the newer document is read, by its uploader, the choice is spent, and the new Fassung is announced', async () => {
    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), attempt)).resolves.toBe(true)

    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe('http://backend:8000/v1/collections/proj_abc/revision')
    expect(JSON.parse(String(init.body))).toMatchObject({ newer_id: 'doc-b', older_id: OLDER_ID, linked: true })
    expect((init.headers as Record<string, string>)['x-user-id']).toBe('user-1')
    expect(forgetChosenRevision).toHaveBeenCalledWith('org-1', 'doc-b')
    expect(setSupersededBy).toHaveBeenCalledWith('org-1', OLDER_ID, 'doc-b')
    expect(announceChosenRevision).toHaveBeenCalledWith('org-1', expect.objectContaining({ id: 'doc-b' }), OLDER_ID)
  })

  it('waits for the backend to learn a document it answered 404 for, and spends the choice only once the link landed', async () => {
    vi.useFakeTimers()
    mockFetch.mockResolvedValueOnce(notKnown())

    const linked = linkChosenRevision('org-1', chosen(OLDER_ID), attempt)
    await vi.runAllTimersAsync()

    await expect(linked).resolves.toBe(true)
    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(vi.mocked(forgetChosenRevision).mock.invocationCallOrder[0]).toBeGreaterThan(mockFetch.mock.invocationCallOrder[1])
    expect(setSupersededBy).toHaveBeenCalledWith('org-1', OLDER_ID, 'doc-b')
    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(announceChosenRevision).toHaveBeenCalledTimes(1)
  })

  it('keeps the choice when the backend still does not know the document, and fails the attempt so the job tries again', async () => {
    vi.useFakeTimers()
    mockFetch.mockImplementation(async () => notKnown())

    const linked = linkChosenRevision('org-1', chosen(OLDER_ID), attempt)
    const refused = expect(linked).rejects.toBeInstanceOf(NotFoundError)
    await vi.runAllTimersAsync()
    await refused

    expect(mockFetch).toHaveBeenCalledTimes(3)
    expect(forgetChosenRevision).not.toHaveBeenCalled()
    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(setSupersededBy).not.toHaveBeenCalled()
  })

  it('marks the choice unlinked when the last attempt fails, so the plan asks for the link instead of losing it', async () => {
    vi.useFakeTimers()
    mockFetch.mockImplementation(async () => notKnown())

    const linked = linkChosenRevision('org-1', chosen(OLDER_ID), lastAttempt)
    await vi.runAllTimersAsync()

    await expect(linked).resolves.toBe(false)
    expect(markChosenRevisionUnlinked).toHaveBeenCalledWith('org-1', 'doc-b')
    expect(forgetChosenRevision).not.toHaveBeenCalled()
    expect(setSupersededBy).not.toHaveBeenCalled()
    expect(announceChosenRevision).not.toHaveBeenCalled()
  })

  it('forgets the choice at once when the backend refuses the pair, so the file stays uploaded and its suggestion asks', async () => {
    for (const status of [400, 409, 422]) {
      mockFetch.mockClear()
      vi.mocked(forgetChosenRevision).mockClear()
      mockFetch.mockResolvedValue(new Response(JSON.stringify({ detail: 'loop' }), { status }))

      await expect(linkChosenRevision('org-1', chosen(OLDER_ID), attempt)).resolves.toBe(false)

      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(forgetChosenRevision).toHaveBeenCalledWith('org-1', 'doc-b')
    }
    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(setSupersededBy).not.toHaveBeenCalled()
  })

  it('marks the choice unlinked when the last attempt meets a backend error or a timeout', async () => {
    mockFetch.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), lastAttempt)).resolves.toBe(false)

    mockFetch.mockImplementationOnce(timedOut)
    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), lastAttempt)).resolves.toBe(false)

    expect(vi.mocked(markChosenRevisionUnlinked).mock.calls).toEqual([['org-1', 'doc-b'], ['org-1', 'doc-b']])
    expect(forgetChosenRevision).not.toHaveBeenCalled()
  })

  it('fails an earlier attempt that meets a backend error, so the job tries again', async () => {
    mockFetch.mockResolvedValueOnce(new Response('', { status: 502 }))

    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), attempt)).rejects.toThrow()

    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(forgetChosenRevision).not.toHaveBeenCalled()
  })

  it('finishes as linked when the request timed out but the backend holds the link', async () => {
    mockFetch.mockImplementationOnce(timedOut)
    vi.mocked(readRevisionLinkNames).mockResolvedValueOnce(null).mockResolvedValueOnce({
      supersededBy: null,
      supersedes: [OLDER_ID],
      suggestion: null,
      change: null,
    })

    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), lastAttempt)).resolves.toBe(true)

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(setSupersededBy).toHaveBeenCalledWith('org-1', OLDER_ID, 'doc-b')
    expect(forgetChosenRevision).toHaveBeenCalledWith('org-1', 'doc-b')
    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(announceChosenRevision).toHaveBeenCalledTimes(1)
  })

  it('reads the choice again before the first link, so a „Nein“ or a link by hand since the job read the row is neither overridden nor joined', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(rows(unchosen()))

    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), attempt)).resolves.toBe(false)

    expect(mockFetch).not.toHaveBeenCalled()
    expect(setSupersededBy).not.toHaveBeenCalled()
    expect(forgetChosenRevision).not.toHaveBeenCalled()
    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(announceChosenRevision).not.toHaveBeenCalled()
  })

  it('stops before a retry once a person linked the newer document by hand meanwhile, and links nothing twice', async () => {
    vi.useFakeTimers()
    mockFetch.mockResolvedValueOnce(notKnown())
    vi.mocked(findDocumentInOrg).mockImplementation(rows(chosen(OLDER_ID), unchosen()))

    const linked = linkChosenRevision('org-1', chosen(OLDER_ID), attempt)
    await vi.runAllTimersAsync()

    await expect(linked).resolves.toBe(false)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(setSupersededBy).not.toHaveBeenCalled()
    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(announceChosenRevision).not.toHaveBeenCalled()
  })

  it('fails the attempt, not the choice, when the request timed out and the backend’s links cannot be read', async () => {
    mockFetch.mockImplementationOnce(timedOut)
    vi.mocked(refreshRevisionLinkNames).mockResolvedValueOnce(false)

    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), lastAttempt)).rejects.toBeInstanceOf(UpstreamError)

    expect(markChosenRevisionUnlinked).not.toHaveBeenCalled()
    expect(forgetChosenRevision).not.toHaveBeenCalled()
    expect(setSupersededBy).not.toHaveBeenCalled()
  })

  it('finishes a link the backend holds: the older one replaced with its number floor, the choice spent, the new Fassung told', async () => {
    vi.mocked(keepNumbersAboveReplaced).mockClear()
    const newer = chosen(OLDER_ID)
    const older = doc({ id: OLDER_ID, filename: 'Grundriss_A.pdf' })

    await finishChosenRevision('org-1', newer, older)

    expect(setSupersededBy).toHaveBeenCalledWith('org-1', OLDER_ID, 'doc-b')
    expect(keepNumbersAboveReplaced).toHaveBeenCalledWith('org-1', OLDER_ID, 'doc-b')
    expect(forgetChosenRevision).toHaveBeenCalledWith('org-1', 'doc-b')
    expect(announceChosenRevision).toHaveBeenCalledWith('org-1', newer, OLDER_ID)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('counts the upload as one with a likely predecessor when its suggestion named the chosen one', async () => {
    vi.mocked(markRevisionLinked).mockClear()
    vi.mocked(markLikelyPredecessor).mockClear()
    vi.mocked(readRevisionLinkNames).mockResolvedValueOnce({
      supersededBy: null,
      supersedes: [],
      suggestion: { of: 'Grundriss_A.pdf', confidence: 1, reason: 'Planindex B folgt auf A', basis: 'title_block' },
      change: null,
    })

    await linkChosenRevision('org-1', chosen(OLDER_ID), attempt)

    const actor = { organizationId: 'org-1', userId: 'user-1' }
    expect(markLikelyPredecessor).toHaveBeenCalledWith(actor, 'doc-b', 'title_block')
    expect(markRevisionLinked).toHaveBeenCalledWith(actor, 'doc-b', 'upload', true)
  })

  it('is dropped when the older document left the collection or was archived since', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(doc({ id: OLDER_ID, lifecycle: 'archived' }))

    await expect(linkChosenRevision('org-1', chosen(OLDER_ID), attempt)).resolves.toBe(false)

    expect(mockFetch).not.toHaveBeenCalled()
    expect(forgetChosenRevision).toHaveBeenCalledWith('org-1', 'doc-b')
  })

  it('asks nothing for a document read without a choice', async () => {
    await expect(linkChosenRevision('org-1', doc({ id: 'doc-b' }), attempt)).resolves.toBe(false)
    expect(forgetChosenRevision).not.toHaveBeenCalled()
  })

  it('is spent when a person links the newer document by hand, or answers the chosen pair', async () => {
    documentsById(chosen(OLDER_ID), doc({ id: OLDER_ID, filename: 'Grundriss_A.pdf' }), doc({ id: 'doc-x', filename: 'Grundriss_X.pdf' }))
    vi.mocked(getAccessibleDocument).mockClear()
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map())
    vi.mocked(shelfReaderFor).mockResolvedValue({ kind: 'member', userId: 'user-1' })

    await setRevisionLink(session, 'doc-b', 'doc-x', false, request)
    expect(forgetChosenRevision).not.toHaveBeenCalled()

    await setRevisionLink(session, 'doc-b', OLDER_ID, false, request)
    expect(forgetChosenRevision).toHaveBeenCalledWith('org-1', 'doc-b')

    vi.mocked(forgetChosenRevision).mockClear()
    await setRevisionLink(session, 'doc-b', 'doc-x', true, request)
    expect(forgetChosenRevision).toHaveBeenCalledWith('org-1', 'doc-b')
  })
})

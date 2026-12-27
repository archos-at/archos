/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/documents/repository', () => ({
  findStoredFilesByCollectionAndFilename: vi.fn(async () => []),
  findReadableStoredFileById: vi.fn(async () => null),
  findUncheckedDocumentOf: vi.fn(async () => null),
}))

vi.mock('@/lib/documents/version-repository', () => ({ listVersionsToServe: vi.fn(async () => []) }))

vi.mock('@/lib/drawing-calibrations/page-read', () => ({ activeCalibrationsOfPage: vi.fn() }))
vi.mock('@/lib/drawing-symbol-sorting/page-read', () => ({ symbolSortingOfPage: vi.fn() }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForScript: vi.fn(async () => {}) }))
vi.mock('@/lib/conversations/personal-shelf-use', () => ({ admitPersonalShelf: vi.fn(async () => []) }))

vi.mock('@/lib/conversations/restricted-use', () => ({
  drawableRestrictedCollections: vi.fn(),
}))

vi.mock('@/lib/db/tenant-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
}))

import { GET } from './route'
import { ApiError } from '@/lib/api/api-error'
import { refuseLicensedFileForScript } from '@/lib/base-knowledge/door-guard'
import { drawableRestrictedCollections } from '@/lib/conversations/restricted-use'
import { admitPersonalShelf } from '@/lib/conversations/personal-shelf-use'
import { withTenant } from '@/lib/db/tenant-context'
import { activeCalibrationsOfPage } from '@/lib/drawing-calibrations/page-read'
import { symbolSortingOfPage } from '@/lib/drawing-symbol-sorting/page-read'
import { findReadableStoredFileById, findStoredFilesByCollectionAndFilename, findUncheckedDocumentOf } from '@/lib/documents/repository'
import { listVersionsToServe } from '@/lib/documents/version-repository'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { REQUEST_CONTEXT_HEADER_NAMES, buildRequestContextEnvelope } from '@/lib/request-context'
import { closedContext } from '@/lib/conversation-context/context.fixtures'
import { TURN_DECISION_HEADER, TURN_DECISION_SIGNATURE_HEADER, decisionOf, signDecision } from '@/lib/conversation-context/wire'

const request = (
  query = '?collection=proj_1&filename=plan.png',
  token: string | null = 'test-token',
  headers: Record<string, string> = {}
): Request =>
  new Request(`http://localhost/api/internal/document-file${query}`, {
    headers: { ...(token ? { 'x-internal-token': token } : {}), ...headers },
  })

const RESTRICTED = 'proj_1_r0123456789ab'
const WRONG_SECRET = 'not-the-signing-secret' // pragma: allowlist secret

function envelope(
  overrides: { collectionScope?: string[]; conversationId?: string | null; secret?: string } = {}
): Record<string, string> {
  const { header, signature } = buildRequestContextEnvelope(
    {
      organizationId: 'org_1',
      userId: 'user_asker',
      projectId: 'p1',
      collectionScope: overrides.collectionScope ?? ['base_corpus', 'proj_1'],
      ...(overrides.conversationId === null ? {} : { conversationId: overrides.conversationId ?? 's_conv_1' }),
      issuedAt: Date.now(),
    },
    overrides.secret ?? 'test-token'
  )
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
  }
}

function decided(
  shelves: string[],
  {
    restricted = [],
    conversationId = 's_conv_1',
    userId = 'user_asker',
    kind = 'chat',
  }: { restricted?: string[]; conversationId?: string; userId?: string; kind?: 'chat' | 'headless' } = {}
): Record<string, string> {
  const closed = closedContext(kind, conversationId)
  const may = { ...closed.may, shelves: shelves.map((collection) => ({ collection, shelf: 'project' as const })), restrictedCollections: restricted }
  const { header, signature } = signDecision(decisionOf({ ...closed, may }, { organizationId: 'org_1', userId }, null, Date.now()), 'test-token')
  return { [TURN_DECISION_HEADER]: header, [TURN_DECISION_SIGNATURE_HEADER]: signature }
}

const STORED = {
  id: '11111111-1111-4111-8111-111111111111',
  organizationId: 'org_1',
  fileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  contentType: 'image/png',
  versionId: null,
  status: 'completed',
  authoredBy: 'user',
  screeningOutcome: 'clean' as const,
  contentHash: 'hash-head',
  screenedHash: 'hash-head',
}

const UNVERSIONED_ANSWER = {
  fileId: STORED.fileId,
  contentType: 'image/png',
  contentHash: 'hash-head',
  versionId: null,
  versionNumber: null,
  versionState: 'unversioned',
  indexCode: null,
  isCurrent: true,
  current: null,
  newerDraft: null,
  versionCount: 0,
}

const versionRow = (overrides: Partial<DocumentVersion>): DocumentVersion =>
  ({
    id: '22222222-2222-4222-8222-222222222222',
    documentId: STORED.id,
    versionNumber: 1,
    state: 'published',
    fileId: STORED.fileId,
    contentType: 'image/png',
    contentHash: 'hash-head',
    screenedHash: 'hash-head',
    ...overrides,
  }) as DocumentVersion

describe('GET /api/internal/document-file', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([])
    vi.mocked(findReadableStoredFileById).mockResolvedValue(null)
    vi.mocked(findUncheckedDocumentOf).mockResolvedValue(null)
    vi.mocked(listVersionsToServe).mockResolvedValue([])
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
  })

  it('400s when the collection is missing/empty, or neither a document id nor a filename names the document', async () => {
    expect((await GET(request('?filename=plan.png'))).status).toBe(400)
    expect((await GET(request('?collection=proj_1'))).status).toBe(400)
    expect((await GET(request('?collection=&filename=plan.png'))).status).toBe(400)
    expect((await GET(request(`?documentId=${STORED.id}`))).status).toBe(400)
    expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    expect(findReadableStoredFileById).not.toHaveBeenCalled()
  })

  describe('by document id', () => {
    const DRAFT = { ...STORED, id: '33333333-3333-4333-8333-333333333333', fileId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }
    const SUBMISSION = { ...STORED, id: '44444444-4444-4444-8444-444444444444', fileId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }

    it('answers the file of the document the id names, of two same-named ones in different folders', async () => {
      vi.mocked(findReadableStoredFileById).mockImplementation(async (id) =>
        [DRAFT, SUBMISSION].find((row) => row.id === id) ?? null
      )

      const draft = await GET(request(`?collection=proj_1&documentId=${DRAFT.id}`))
      const submission = await GET(request(`?collection=proj_1&documentId=${SUBMISSION.id}`))

      expect(await draft.json()).toEqual({ ...UNVERSIONED_ANSWER, documentId: DRAFT.id, fileId: DRAFT.fileId })
      expect(await submission.json()).toMatchObject({ documentId: SUBMISSION.id, fileId: SUBMISSION.fileId })
      expect(vi.mocked(findReadableStoredFileById).mock.calls[0]).toEqual([DRAFT.id, 'proj_1', undefined, {}])
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('prefers the id when the caller also sends the name', async () => {
      vi.mocked(findReadableStoredFileById).mockResolvedValue(DRAFT)
      const res = await GET(request(`?collection=proj_1&documentId=${DRAFT.id}&filename=Plan.pdf&organizationId=org_1`))
      expect(res.status).toBe(200)
      expect(vi.mocked(findReadableStoredFileById).mock.calls[0]).toEqual([DRAFT.id, 'proj_1', 'org_1', {}])
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('400s an id that is not one, rather than falling back to the name', async () => {
      expect((await GET(request('?collection=proj_1&documentId=Plan.pdf&filename=Plan.pdf'))).status).toBe(400)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
      expect(findReadableStoredFileById).not.toHaveBeenCalled()
    })

    it('answers the file of the earlier version a pinned run names by id, once the document itself is readable', async () => {
      const CURRENT = '22222222-2222-4222-8222-222222222222'
      const PINNED = '55555555-5555-4555-8555-555555555555'
      vi.mocked(findReadableStoredFileById).mockResolvedValue({ ...DRAFT, versionId: CURRENT })
      vi.mocked(listVersionsToServe).mockResolvedValue([
        versionRow({ id: PINNED, versionNumber: 1, state: 'superseded', fileId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', contentHash: 'h1', screenedHash: 'h1' }),
        versionRow({ id: CURRENT, versionNumber: 2 }),
      ])
      const res = await GET(request(`?collection=proj_1&documentId=${DRAFT.id}&version=${PINNED}`))
      expect(await res.json()).toMatchObject({ documentId: DRAFT.id, versionId: PINNED, fileId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', isCurrent: false })
    })

    it('404s a pinned version that is not one of the document, never the current file instead', async () => {
      vi.mocked(findReadableStoredFileById).mockResolvedValue(DRAFT)
      vi.mocked(listVersionsToServe).mockResolvedValue([])
      const res = await GET(request(`?collection=proj_1&documentId=${DRAFT.id}&version=55555555-5555-4555-8555-555555555555`))
      expect(res.status).toBe(404)
      expect(await res.json()).toMatchObject({ details: { reason: 'no_such_version' } })
    })

    it('404s an id with no readable row in that collection', async () => {
      vi.mocked(findReadableStoredFileById).mockResolvedValue(null)
      expect((await GET(request(`?collection=proj_1&documentId=${DRAFT.id}`))).status).toBe(404)
      expect(findUncheckedDocumentOf).not.toHaveBeenCalled()
    })
  })

  describe('choosing a version', () => {
    const CURRENT = '22222222-2222-4222-8222-222222222222'
    const OLDER = '66666666-6666-4666-8666-666666666666'
    beforeEach(() => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([{ ...STORED, versionId: CURRENT }])
      vi.mocked(listVersionsToServe).mockResolvedValue([
        versionRow({ id: OLDER, versionNumber: 1, state: 'superseded', fileId: 'ffffffff-ffff-4fff-8fff-ffffffffffff', contentHash: 'h1', screenedHash: 'h1' }),
        versionRow({ id: CURRENT, versionNumber: 2 }),
      ])
    })

    it('serves the asked version with its own file and says which one it served', async () => {
      const res = await GET(request('?collection=proj_1&filename=Plan.pdf&version=v1'))
      expect(await res.json()).toMatchObject({
        versionId: OLDER,
        versionNumber: 1,
        versionState: 'superseded',
        fileId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        isCurrent: false,
        current: { versionId: CURRENT, versionNumber: 2 },
        versionCount: 2,
      })
    })

    it('404s a version the document does not have, naming why, rather than serving the current one', async () => {
      const res = await GET(request('?collection=proj_1&filename=Plan.pdf&version=v7'))
      expect(res.status).toBe(404)
      expect(await res.json()).toMatchObject({ details: { reason: 'no_such_version' } })
    })

    it('400s a selector that is neither v<n> nor an id', async () => {
      expect((await GET(request('?collection=proj_1&filename=Plan.pdf&version=latest'))).status).toBe(400)
    })

    it('lists the history, newest first, when asked', async () => {
      const res = await GET(request('?collection=proj_1&filename=Plan.pdf&history=1'))
      const body = await res.json()
      expect(body.versions.map((entry: { versionNumber: number }) => entry.versionNumber)).toEqual([2, 1])
      expect(body.versions[0]).toMatchObject({ isCurrent: true, readable: true })
    })
  })

  it('answers 409 ambiguous_name when the name alone names more than one document, instead of the newest', async () => {
    vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([
      STORED,
      { ...STORED, id: '55555555-5555-4555-8555-555555555555', fileId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' },
    ])
    const res = await GET(request('?collection=proj_1&filename=Plan.pdf'))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'CONFLICT', details: { reason: 'ambiguous_name' } })
  })

  it('404s when the document index has no row for the pair', async () => {
    vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([])
    const res = await GET(request())
    expect(res.status).toBe(404)
    expect(vi.mocked(findStoredFilesByCollectionAndFilename).mock.calls[0]).toEqual(['proj_1', 'plan.png', undefined, {}])
  })

  it('names the file of the file service and its type, and no key and no bucket', async () => {
    vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])

    const res = await GET(request())

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ...UNVERSIONED_ANSWER, documentId: STORED.id })
  })

  describe("with the turn's signed envelope", () => {
    beforeEach(() => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      vi.mocked(drawableRestrictedCollections).mockResolvedValue([])
    })

    it('answers for a collection the envelope signs, in the organization it names', async () => {
      const res = await GET(request('?collection=proj_1&filename=plan.png', 'test-token', envelope()))
      expect(res.status).toBe(200)
      expect(vi.mocked(withTenant).mock.calls[0][0]).toEqual({ organizationId: 'org_1', userId: 'user_asker' })
      expect(vi.mocked(findStoredFilesByCollectionAndFilename).mock.calls[0]).toEqual(['proj_1', 'plan.png', 'org_1', { userId: 'user_asker' }])
    })

    it('refuses a script the file of a copy kept from an agent, and nobody else', async () => {
      vi.mocked(refuseLicensedFileForScript).mockRejectedValue(new ApiError(403, 'LICENSED_COPY_NOT_SENT', 'not sent'))
      const script = await GET(request('?collection=proj_1&filename=plan.png&forScript=1', 'test-token', envelope()))
      expect(script.status).toBe(403)
      expect(vi.mocked(refuseLicensedFileForScript)).toHaveBeenCalledWith('org_1', STORED.id)
      const look = await GET(request('?collection=proj_1&filename=plan.png', 'test-token', envelope()))
      expect(look.status).toBe(200)
    })

    it.each([
      ['uploaded', 'still_reading'],
      ['pending', 'still_reading'],
      ['processing', 'still_reading'],
      ['failed', 'unread'],
      ['cancelled', 'unread'],
      ['quarantined', 'held'],
    ])('tells the person who uploaded a %s document why it is not served: %s', async (status, reason) => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([])
      vi.mocked(findUncheckedDocumentOf).mockResolvedValue({ status })

      const byName = await GET(request('?collection=proj_1&filename=plan.dxf', 'test-token', envelope()))
      const byId = await GET(request(`?collection=proj_1&documentId=${STORED.id}`, 'test-token', envelope()))

      for (const res of [byName, byId]) {
        expect(res.status).toBe(404)
        const body = await res.json()
        expect(body).toMatchObject({ details: { reason } })
        expect(body).not.toHaveProperty('fileId')
      }
      expect(vi.mocked(findUncheckedDocumentOf).mock.calls).toEqual([
        ['user_asker', { filename: 'plan.dxf' }, 'proj_1', 'org_1'],
        ['user_asker', { documentId: STORED.id }, 'proj_1', 'org_1'],
      ])
    })

    it('404s a collection outside the signed scope, before any lookup', async () => {
      const res = await GET(request('?collection=proj_other&filename=plan.png', 'test-token', envelope()))
      expect(res.status).toBe(404)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('404s a query naming another organization than the envelope', async () => {
      const res = await GET(
        request('?collection=proj_1&filename=plan.png&organizationId=org_2', 'test-token', envelope())
      )
      expect(res.status).toBe(404)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('401s an envelope that does not verify, rather than falling back to the name', async () => {
      const res = await GET(
        request('?collection=proj_1&filename=plan.png', 'test-token', envelope({ secret: WRONG_SECRET }))
      )
      expect(res.status).toBe(401)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('answers for a restricted folder the asker and the audience may read now', async () => {
      vi.mocked(drawableRestrictedCollections).mockResolvedValue([RESTRICTED])
      const headers = envelope({ collectionScope: ['proj_1', RESTRICTED] })
      const res = await GET(request(`?collection=${RESTRICTED}&filename=gehalt.png`, 'test-token', headers))
      expect(res.status).toBe(200)
      expect(vi.mocked(drawableRestrictedCollections).mock.calls[0]).toEqual([
        { organizationId: 'org_1', conversationId: 's_conv_1', userId: 'user_asker', projectId: 'p1' },
        [RESTRICTED],
      ])
    })

    it('404s a restricted folder the asker lost read on, though the scope still signs it', async () => {
      vi.mocked(drawableRestrictedCollections).mockResolvedValue([])
      const headers = envelope({ collectionScope: ['proj_1', RESTRICTED] })
      const query = `?collection=${RESTRICTED}&filename=gehalt.png`
      const res = await GET(request(query, 'test-token', headers))
      expect(res.status).toBe(404)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('answers a call that names no chat for its owner’s own shelf alone, which nothing records, and no one else’s (ADR-0193)', async () => {
      const own = 'personal_org_1__user_asker'
      const colleagues = 'personal_org_1__user_ina'
      const headers = envelope({ collectionScope: [own, colleagues], conversationId: null })
      const read = async (collection: string) => (await GET(request(`?collection=${collection}&filename=plan.png`, 'test-token', headers))).status

      expect(await read(own)).toBe(200)
      expect(await read(colleagues)).toBe(404)
      expect(admitPersonalShelf).not.toHaveBeenCalled()
    })

    it('404s a restricted folder in an envelope with no conversation to admit it in', async () => {
      const headers = envelope({ collectionScope: ['proj_1', RESTRICTED], conversationId: null })
      const res = await GET(request(`?collection=${RESTRICTED}&filename=gehalt.png`, 'test-token', headers))
      expect(res.status).toBe(404)
      expect(drawableRestrictedCollections).not.toHaveBeenCalled()
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })
  })

  describe('without an envelope', () => {
    it('never answers for a restricted folder, in either spelling', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      expect((await GET(request(`?collection=${RESTRICTED}&filename=gehalt.png`))).status).toBe(404)
      expect((await GET(request(`?collection=${RESTRICTED.toUpperCase()}&filename=gehalt.png`))).status).toBe(404)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
      expect(drawableRestrictedCollections).not.toHaveBeenCalled()
    })

    it('never answers for a person’s own shelf, which only its owner’s signed envelope reaches (ADR-0193)', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      expect((await GET(request('?collection=personal_org_1__user_asker&filename=plan.png&organizationId=org_1'))).status).toBe(404)
      expect((await GET(request('?collection=PERSONAL_org_1__user_asker&filename=plan.png'))).status).toBe(404)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('serves the owner’s own shelf only once its live admission under the turn’s decision holds (ADR-0193)', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      const own = 'personal_org_1__user_asker'
      const url = `?collection=${own}&filename=plan.png`
      const headers = { ...envelope({ collectionScope: [own] }), ...decided([own], { restricted: [own] }) }

      expect((await GET(request(url, 'test-token', envelope({ collectionScope: [own] })))).status).toBe(404)
      expect((await GET(request(url, 'test-token', headers))).status).toBe(404)
      vi.mocked(admitPersonalShelf).mockResolvedValueOnce([own])
      expect((await GET(request(url, 'test-token', headers))).status).toBe(200)
      expect(admitPersonalShelf).toHaveBeenLastCalledWith(
        { organizationId: 'org_1', conversationId: 's_conv_1', userId: 'user_asker', answerMessageId: null },
        [own],
        expect.objectContaining({ conversationId: 's_conv_1' }),
      )
    })
  })

  describe('with a turn decision', () => {
    it('serves only what the decision lets the turn draw on, though the envelope signs more', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      const headers = { ...envelope(), ...decided(['base_corpus']) }
      expect((await GET(request('?collection=proj_1&filename=plan.png', 'test-token', headers))).status).toBe(404)
      expect((await GET(request('?collection=base_corpus&filename=plan.png', 'test-token', headers))).status).toBe(200)
    })

    it('serves a socket turn whose envelope signs no scope, from its decision’s shelves (ADR-0194)', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      const headers = { ...envelope({ collectionScope: [] }), ...decided(['proj_1']) }
      expect((await GET(request('?collection=proj_1&filename=plan.png', 'test-token', headers))).status).toBe(200)
      expect((await GET(request('?collection=base_corpus&filename=plan.png', 'test-token', headers))).status).toBe(404)
    })

    it('serves the document check, a headless socket turn, its focused document from its decision (ADR-0194)', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      const headers = { ...envelope({ collectionScope: [] }), ...decided(['proj_1'], { kind: 'headless' }) }
      expect((await GET(request('?collection=proj_1&filename=plan.png', 'test-token', headers))).status).toBe(200)
      expect((await GET(request('?collection=base_corpus&filename=plan.png', 'test-token', headers))).status).toBe(404)
    })

    it('404s under a decision made for another conversation or asker', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      for (const other of [decided(['proj_1'], { conversationId: 's_other' }), decided(['proj_1'], { userId: 'user_other' })]) {
        expect((await GET(request(undefined, 'test-token', { ...envelope(), ...other }))).status).toBe(404)
      }
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })

    it('reaches the live check for a restricted folder only when the decision names it', async () => {
      vi.mocked(drawableRestrictedCollections).mockResolvedValue([RESTRICTED])
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      const scope = envelope({ collectionScope: ['proj_1', RESTRICTED] })
      const query = `?collection=${RESTRICTED}&filename=gehalt.png`
      expect((await GET(request(query, 'test-token', { ...scope, ...decided(['proj_1', RESTRICTED]) }))).status).toBe(404)
      expect(drawableRestrictedCollections).not.toHaveBeenCalled()
      const allowed = decided(['proj_1', RESTRICTED], { restricted: [RESTRICTED] })
      expect((await GET(request(query, 'test-token', { ...scope, ...allowed }))).status).toBe(200)
    })

    it('refuses a forged decision', async () => {
      const forged = { ...decided(['proj_1']), [TURN_DECISION_SIGNATURE_HEADER]: '0'.repeat(64) }
      expect((await GET(request(undefined, 'test-token', { ...envelope(), ...forged }))).status).toBe(401)
      expect(findStoredFilesByCollectionAndFilename).not.toHaveBeenCalled()
    })
  })

  // A person's calibrations for the measuring tool (migration 0236): only under the turn's envelope.
  describe('with calibrationsPage', () => {
    const VERSIONED = { ...STORED, versionId: '22222222-2222-4222-8222-222222222222' }
    const CALIBRATION = {
      id: '33333333-3333-4333-8333-333333333333',
      region: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 },
      from: { x: 0.2, y: 0.2 },
      to: { x: 0.4, y: 0.2 },
      lengthM: 5,
      scope: 'page' as const,
      page: 2,
      referenceSize: null,
    }
    const SORTING = {
      kinds: [{ name: 'Steckdose', looks: 'a circle', role: 'counted' as const }],
      groups: [{ fingerprint: 'fp-a', nothing: 0.1, shares: { Steckdose: 0.9 } }],
    }
    const query = '?collection=proj_1&filename=plan.png&calibrationsPage=2'

    beforeEach(() => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([VERSIONED])
      vi.mocked(listVersionsToServe).mockImplementation(async (documentId) =>
        documentId === VERSIONED.id ? [versionRow({ id: VERSIONED.versionId })] : []
      )
      vi.mocked(activeCalibrationsOfPage).mockResolvedValue([CALIBRATION])
      vi.mocked(symbolSortingOfPage).mockResolvedValue(SORTING)
    })

    it('carries the active calibrations of that page of the version, in the signed organization', async () => {
      const res = await GET(request(query, 'test-token', envelope()))
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ documentId: VERSIONED.id, versionId: VERSIONED.versionId, calibrations: [CALIBRATION] })
      expect(vi.mocked(activeCalibrationsOfPage).mock.calls[0]).toEqual([
        'org_1',
        { documentId: VERSIONED.id, versionId: VERSIONED.versionId, page: 2 },
      ])
    })

    // The agent's sorting of the page's symbols into the kinds it names (migration 0296), kept per version.
    it('carries the stored symbol sorting of that page of the version beside them', async () => {
      const res = await GET(request(query, 'test-token', envelope()))
      expect(await res.json()).toMatchObject({ symbolSorting: SORTING })
      expect(vi.mocked(symbolSortingOfPage).mock.calls[0]).toEqual([
        'org_1',
        { documentId: VERSIONED.id, versionId: VERSIONED.versionId, page: 2 },
      ])
    })

    it('carries none without an envelope, and reads none', async () => {
      const res = await GET(request(query))
      expect(await res.json()).toMatchObject({ calibrations: [], symbolSorting: null })
      expect(activeCalibrationsOfPage).not.toHaveBeenCalled()
      expect(symbolSortingOfPage).not.toHaveBeenCalled()
    })

    it('keys them on the version it served, not on the current one', async () => {
      vi.mocked(listVersionsToServe).mockResolvedValue([
        versionRow({ id: '44444444-4444-4444-8444-444444444444', versionNumber: 1, state: 'superseded', fileId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', contentHash: 'h1', screenedHash: 'h1' }),
        versionRow({ id: VERSIONED.versionId, versionNumber: 2 }),
      ])
      const res = await GET(request(`${query}&version=v1`, 'test-token', envelope()))
      expect(await res.json()).toMatchObject({ versionId: '44444444-4444-4444-8444-444444444444', versionNumber: 1, isCurrent: false })
      expect(vi.mocked(activeCalibrationsOfPage).mock.calls[0]).toEqual([
        'org_1',
        { documentId: VERSIONED.id, versionId: '44444444-4444-4444-8444-444444444444', page: 2 },
      ])
    })

    it('carries none for a document with no version row', async () => {
      vi.mocked(findStoredFilesByCollectionAndFilename).mockResolvedValue([STORED])
      vi.mocked(listVersionsToServe).mockResolvedValue([])
      const res = await GET(request(query, 'test-token', envelope()))
      expect(await res.json()).toMatchObject({ calibrations: [], symbolSorting: null })
      expect(activeCalibrationsOfPage).not.toHaveBeenCalled()
      expect(symbolSortingOfPage).not.toHaveBeenCalled()
    })
  })
})

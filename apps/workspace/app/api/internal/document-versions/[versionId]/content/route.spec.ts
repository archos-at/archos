/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn() }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSession: vi.fn() }))

vi.mock('@/lib/documents/version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  findDocumentVersionInOrg: vi.fn(),
  compareAndSwapVersionState: vi.fn(),
  findDocumentVersion: vi.fn(),
  listDocumentVersionSummaries: vi.fn(),
  findOpenVersion: vi.fn(),
  findPublishedVersion: vi.fn(),
  insertDocumentVersion: vi.fn(),
  listDocumentVersions: vi.fn(),
  nextVersionNumber: vi.fn(),
  promoteVersionToPublished: vi.fn(),
  setDocumentLifecycle: vi.fn(),
}))

vi.mock('@/lib/documents/repository', () => ({
  findDocumentInOrg: vi.fn(),
  findFolderPathInProject: vi.fn(),
}))

vi.mock('@/lib/conversations/repository', () => ({ findConversationInOrg: vi.fn() }))

const files = vi.hoisted(() => ({ bytes: vi.fn() }))
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files,
}))

vi.mock('@/lib/db/tenant-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
}))

import { findDocumentVersionInOrg } from '@/lib/documents/version-repository'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { findConversationInOrg } from '@/lib/conversations/repository'
import { withTenant } from '@/lib/db/tenant-context'
import { FilesRefusal } from '@/lib/files/client'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { buildRequestContextEnvelope, REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'
import { GET } from './route'

const VERSION = '22222222-2222-4222-8222-222222222222'
const DOCUMENT = '11111111-1111-4111-8111-111111111111'

const CONVERSATION = 'conv_1'

const params = { params: Promise.resolve({ versionId: VERSION }) }

function envelopeHeaders(organizationId = 'org_1', conversationId: string | null = CONVERSATION) {
  const { header, signature } = buildRequestContextEnvelope(
    { organizationId, userId: 'user_1', projectId: null, conversationId, collectionScope: [], issuedAt: Date.now() },
    'test-token',
  )
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
  }
}

const request = (
  query = `?organizationId=org_1&conversationId=${CONVERSATION}`,
  token: string | null = 'test-token',
  envelope: Record<string, string> = envelopeHeaders(),
): Request =>
  new Request(`http://localhost/api/internal/document-versions/${VERSION}/content${query}`, {
    headers: token ? { 'x-internal-token': token, ...envelope } : envelope,
  })

const version = {
  id: VERSION,
  documentId: DOCUMENT,
  organizationId: 'org_1',
  versionNumber: 3,
  state: 'in_review' as const,
  contentType: 'text/markdown',
  contentHash: 'hash-3',
  fileSize: 42,
}

const document = { id: DOCUMENT, filename: 'piloti/doc-1/befund.md', displayName: 'Befund Fluchtwege' }

function versionExistsInOrg1(): void {
  vi.mocked(findDocumentVersionInOrg).mockImplementation(async (id: string, organizationId: string) =>
    id === VERSION && organizationId === 'org_1' ? (version as never) : null
  )
  vi.mocked(findDocumentInOrg).mockImplementation(async (id: string, organizationId: string) =>
    id === DOCUMENT && organizationId === 'org_1' ? (document as never) : null
  )
  files.bytes.mockImplementation(async () => new Response('# Befund\n\nAbschnitt 3: GK 4.\n'))
  vi.mocked(findConversationInOrg).mockImplementation(async (id: string, organizationId: string) =>
    id === CONVERSATION && organizationId === 'org_1'
      ? ({ subjectResourceType: 'document', subjectResourceId: DOCUMENT } as never)
      : null
  )
}

describe('GET /api/internal/document-versions/[versionId]/content', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValue({ userId: 'user_1' } as AuthorizedSession)
  })

  describe('the service token', () => {
    it('rejects a missing or wrong token before it reads anything', async () => {
      expect((await GET(request('?organizationId=org_1', null), params)).status).toBe(403)
      expect((await GET(request('?organizationId=org_1', 'wrong'), params)).status).toBe(403)
      expect(findDocumentVersionInOrg).not.toHaveBeenCalled()
    })

    it('fails closed when the token is unconfigured', async () => {
      vi.stubEnv('INTERNAL_API_TOKEN', undefined)
      expect((await GET(request(), params)).status).toBe(503)
    })
  })

  describe('the signed request context', () => {
    it('reads nothing on the service token alone', async () => {
      versionExistsInOrg1()
      expect((await GET(request(undefined, 'test-token', {}), params)).status).toBe(401)
      expect(findDocumentVersionInOrg).not.toHaveBeenCalled()
    })

    it('400s an organization, a conversation or an asker the envelope does not name', async () => {
      versionExistsInOrg1()
      for (const query of [
        `?organizationId=org_2&conversationId=${CONVERSATION}`,
        '?organizationId=org_1&conversationId=conv_elsewhere',
        `?organizationId=org_1&conversationId=${CONVERSATION}&userId=user_2`,
      ]) {
        expect((await GET(request(query), params)).status).toBe(400)
      }
      expect((await GET(request(undefined, 'test-token', envelopeHeaders('org_1', null)), params)).status).toBe(400)
      expect(findDocumentVersionInOrg).not.toHaveBeenCalled()
    })

    it('reads nothing for a person who is no longer a member of the office', async () => {
      versionExistsInOrg1()
      vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(null)

      expect((await GET(request(), params)).status).toBe(403)
      expect(findDocumentVersionInOrg).not.toHaveBeenCalled()
    })
  })

  describe('tenancy', () => {
    it('400s without an organization, rather than reading unscoped', async () => {
      expect((await GET(request(''), params)).status).toBe(400)
      expect((await GET(request('?organizationId='), params)).status).toBe(400)
      expect(findDocumentVersionInOrg).not.toHaveBeenCalled()
    })

    it('400s without a conversation, which is the other half of the address', async () => {
      expect((await GET(request('?organizationId=org_1'), params)).status).toBe(400)
      expect(findDocumentVersionInOrg).not.toHaveBeenCalled()
    })

    it('404s when the conversation is about a DIFFERENT document', async () => {
      versionExistsInOrg1()
      vi.mocked(findConversationInOrg).mockResolvedValue({
        subjectResourceType: 'document',
        subjectResourceId: 'some-other-document',
      } as never)

      const res = await GET(request(), params)
      expect(res.status).toBe(404)
      expect(files.bytes).not.toHaveBeenCalled()
    })

    it('404s for an ordinary chat, which is about nothing', async () => {
      versionExistsInOrg1()
      vi.mocked(findConversationInOrg).mockResolvedValue({
        subjectResourceType: null,
        subjectResourceId: null,
      } as never)

      expect((await GET(request(), params)).status).toBe(404)
    })

    it('404s for a conversation in another tenant', async () => {
      versionExistsInOrg1()
      expect(
        (
          await GET(
            request(`?organizationId=org_1&conversationId=conv_elsewhere`, 'test-token', envelopeHeaders('org_1', 'conv_elsewhere')),
            params,
          )
        ).status,
      ).toBe(404)
    })

    it('404s a version id belonging to another organization', async () => {
      versionExistsInOrg1()
      const res = await GET(
        request(`?organizationId=org_2&conversationId=${CONVERSATION}`, 'test-token', envelopeHeaders('org_2')),
        params,
      )

      expect(res.status).toBe(404)
      expect(await res.json()).toMatchObject({ error: expect.stringMatching(/not found/i) })
      expect(vi.mocked(findDocumentVersionInOrg).mock.calls[0]).toEqual([VERSION, 'org_2'])
    })

    it('opens the tenant slot as the envelope’s person', async () => {
      versionExistsInOrg1()
      await GET(request(), params)
      expect(vi.mocked(withTenant).mock.calls[0][0]).toEqual({ organizationId: 'org_1', userId: 'user_1' })
    })

    it('404s when the version is there but its document is not this tenant’s', async () => {
      versionExistsInOrg1()
      vi.mocked(findDocumentInOrg).mockResolvedValue(null)
      expect((await GET(request(), params)).status).toBe(404)
    })
  })

  describe('what it answers with', () => {
    it('hands back the text plus what a filing record is made of', async () => {
      versionExistsInOrg1()
      const res = await GET(request(), params)

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        documentId: DOCUMENT,
        versionId: VERSION,
        versionNumber: 3,
        state: 'in_review',
        contentHash: 'hash-3',
        contentType: 'text/markdown',
        filename: 'piloti/doc-1/befund.md',
        displayName: 'Befund Fluchtwege',
        content: '# Befund\n\nAbschnitt 3: GK 4.\n',
        drewOnRestrictedFolder: false,
      })
    })

    it('says the file is missing when the file service no longer holds it', async () => {
      versionExistsInOrg1()
      files.bytes.mockRejectedValue(new FilesRefusal('bytes', 404, { error: 'no_such_file', message: 'gone' }))
      const response = await GET(request(), params)
      expect([response.status, (await response.json()).code]).toEqual([410, 'FILE_MISSING'])
    })
  })
})

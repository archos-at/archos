// @disk-inputs: app/api/internal/document-versions/route.ts
/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/access', () => ({
  getAccessibleDocument: vi.fn(async (_session: unknown, id: string) => ({ id, folderId: null })),
}))
vi.mock('@/lib/documents/version-repository', () => ({
  findOpenVersion: vi.fn(async () => null),
  findPublishedVersion: vi.fn(async () => ({ id: 'ver-pub', state: 'published', contentHash: 'sha256:person', versionNumber: 3 })),
}))
vi.mock('@/lib/documents/lifecycle', () => ({
  toDocumentVersionView: (value: unknown) => value,
}))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSession: vi.fn() }))
vi.mock('@/lib/db/tenant-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
}))

import { getAccessibleDocument } from '@/lib/documents/access'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import { withTenant } from '@/lib/db/tenant-context'
import {
  REQUEST_CONTEXT_HEADER_NAMES,
  buildRequestContextEnvelope,
  REQUEST_CONTEXT_MAX_AGE_MS,
} from '@/lib/request-context'
import { POST } from './route'

const SECRET = 'internal-token-for-tests' // pragma: allowlist secret
const DOC = '11111111-1111-4111-8111-111111111111'
const PROJECT = '33333333-3333-4333-8333-333333333333'

const STATUS = { op: 'status', documentId: DOC }

const session = {
  userId: 'user_requester',
  email: 'r@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}

function envelopeHeaders(
  overrides: { issuedAt?: number; userId?: string; projectId?: string | null; collectionScope?: string[] } = {},
) {
  const { header, signature } = buildRequestContextEnvelope(
    {
      organizationId: 'org_1',
      userId: overrides.userId ?? 'user_requester',
      ...(overrides.projectId === null ? {} : { projectId: overrides.projectId ?? PROJECT }),
      ...(overrides.collectionScope ? { collectionScope: overrides.collectionScope } : {}),
      conversationId: 's_conv_1',
      issuedAt: overrides.issuedAt ?? Date.now(),
    },
    SECRET,
  )
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
  }
}

function call(body: unknown, headers: Record<string, string> = envelopeHeaders()) {
  return POST(
    new Request('https://example.test/api/internal/document-versions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': SECRET,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(session)
})

describe('the status read', () => {
  it('answers the current Fassung of a document the agent filed, so a run knows when a person changed it', async () => {
    const response = await call(STATUS)
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({
      documentId: DOC,
      version: { id: 'ver-pub', contentHash: 'sha256:person', versionNumber: 3 },
    })
  })

  it('admits no other op: filing and submitting go through the catalog operations', async () => {
    for (const op of ['create', 'create_file', 'update', 'update_file', 'revise_file', 'submit']) {
      const response = await call({ op, documentId: DOC })
      expect(response.status, op).toBe(400)
    }
  })
})

describe('identity comes from the signed envelope, never from the body', () => {
  it('refuses a request with no envelope, before it reads the body', async () => {
    const response = await call(STATUS, {})
    expect(response.status).toBe(401)
    expect(getAccessibleDocument).not.toHaveBeenCalled()
  })

  it('refuses a tampered signature', async () => {
    const headers = envelopeHeaders()
    const signature = headers[REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]
    headers[REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG] =
      (signature[0] === '0' ? '1' : '0') + signature.slice(1)

    expect((await call(STATUS, headers)).status).toBe(401)
  })

  it('refuses a replayed envelope once its window has passed', async () => {
    const response = await call(STATUS, envelopeHeaders({ issuedAt: Date.now() - REQUEST_CONTEXT_MAX_AGE_MS - 1000 }))
    expect(response.status).toBe(401)
  })

  it('acts as the envelope’s user, resolved through the pinned session', async () => {
    await call(STATUS)

    expect(resolvePinnedRequesterSession).toHaveBeenCalledWith({
      userId: 'user_requester',
      email: null,
      organizationId: 'org_1',
    })
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, DOC)
  })

  it('opens the tenant scope from the envelope’s organization', async () => {
    await call(STATUS)
    expect(withTenant).toHaveBeenCalledWith({ organizationId: 'org_1', userId: 'user_requester' }, expect.any(Function))
  })

  it('refuses a requester who is no longer a member', async () => {
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(null)
    expect((await call(STATUS)).status).toBe(403)
  })

  it('refuses the internal token being absent', async () => {
    const response = await POST(
      new Request('https://example.test/api/internal/document-versions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...envelopeHeaders() },
        body: JSON.stringify(STATUS),
      }),
    )
    expect(response.status).toBe(403)
  })
})

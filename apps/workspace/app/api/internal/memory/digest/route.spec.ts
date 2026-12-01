/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(),
}))

vi.mock('@/lib/projects/memory-service', () => ({
  buildMemoryDigests: vi.fn(),
  PROJECT_MEMORY_MAX_RESTRICTED_FOLDERS: 20,
  resolveProjectOrganization: vi.fn(),
}))

vi.mock('@/lib/documents/review-decisions', () => ({ buildReviewDecisionsBlock: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({
  ANY_MEMBER: { levels: {}, seesEverything: false },
  clearanceOfMember: vi.fn(async () => ({ levels: { 'folder-secret': 'read' }, seesEverything: false })),
  readableFolderIdsFor: vi.fn(
    async (_org: string, _project: string, clearance: { levels: Record<string, 'read' | 'write'> }) =>
      clearance.levels['folder-secret'] ? ['folder-open', 'folder-secret'] : ['folder-open']
  ),
}))
vi.mock('@/lib/conversations/restricted-use', () => ({
  admitSourceFolders: vi.fn(async (_request: unknown, folderIds: string[]) => ({
    admitted: folderIds,
    refused: [],
    recorded: folderIds,
  })),
}))
vi.mock('@/lib/projects/proposal-decisions', () => ({
  buildProposalDecisionsBlock: vi.fn(async () => null),
  composeMemoryContext: (digest: string | null, decisions: string | null, reviewDecisions: string | null = null) =>
    [digest, decisions, reviewDecisions].filter(Boolean).join('\n\n') || null,
}))

import { buildMemoryDigests, resolveProjectOrganization } from '@/lib/projects/memory-service'

const digests = (ranked: string | null, recalled: string | null = null) => ({
  ranked,
  standingProject: null,
  standingOffice: null,
  recalled,
})
import { buildProposalDecisionsBlock } from '@/lib/projects/proposal-decisions'
import { buildReviewDecisionsBlock } from '@/lib/documents/review-decisions'
import { clearanceOfMember, readableFolderIdsFor } from '@/lib/authz/folder-access'
import { admitSourceFolders } from '@/lib/conversations/restricted-use'
import { GET } from './route'

const DEV_DEFAULT_TOKEN = 'grid-internal-dev-token'
const REAL_TOKEN = 'a-real-secret-token'
const PROJECT_ID = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'
const ORG_ID = 'org_123'

const makeRequest = (query: string, token?: string) =>
  new Request(`https://example.test/api/internal/memory/digest${query}`, {
    method: 'GET',
    headers: token ? { 'x-grid-internal-token': token } : {},
  })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('GET /api/internal/memory/digest', () => {
  it('returns 503 when the internal token is not configured', async () => {
    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, REAL_TOKEN))
    expect(response.status).toBe(503)
    expect(buildMemoryDigests).not.toHaveBeenCalled()
  })

  it('returns 403 for a wrong token', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, 'nope'))
    expect(response.status).toBe(403)
    expect(buildMemoryDigests).not.toHaveBeenCalled()
  })

  it('returns 403 when the token header is missing', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`))
    expect(response.status).toBe(403)
  })

  it('refuses the well-known dev default token outside dev environments (503)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', DEV_DEFAULT_TOKEN)
    vi.stubEnv('NODE_ENV', 'production')
    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, DEV_DEFAULT_TOKEN))
    expect(response.status).toBe(503)
  })

  it('returns 400 when neither projectId nor organizationId is provided', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    const response = await GET(makeRequest('', REAL_TOKEN))
    expect(response.status).toBe(400)
    expect(buildMemoryDigests).not.toHaveBeenCalled()
  })

  it('returns the digest for a valid token (200)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests('PROJECT_MEMORY v1\n- [decision | high | user_confirmed] "x"'))

    const response = await GET(
      makeRequest(`?projectId=${PROJECT_ID}&organizationId=${ORG_ID}`, REAL_TOKEN)
    )

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.digest).toContain('PROJECT_MEMORY v1')
    expect(buildMemoryDigests).toHaveBeenCalledWith(PROJECT_ID, ORG_ID, {
      query: undefined,
      readableFolderIds: expect.any(Array),
      admitRestricted: expect.any(Function),
    })
  })

  it('returns digest:null (200) when there is no active memory', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests(null))

    const response = await GET(makeRequest(`?organizationId=${ORG_ID}`, REAL_TOKEN))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.digest).toBeNull()
    expect(buildMemoryDigests).toHaveBeenCalledWith(undefined, ORG_ID, {
      query: undefined,
      readableFolderIds: expect.any(Array),
      admitRestricted: expect.any(Function),
    })
  })

  it('returns 500 when the digest builder throws', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(resolveProjectOrganization).mockResolvedValue(ORG_ID)
    vi.mocked(buildMemoryDigests).mockRejectedValue(new Error('db down'))

    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, REAL_TOKEN))
    expect(response.status).toBe(500)
  })

  describe('a request that names only a project', () => {
    it('resolves the tenant from the project row and reads the digest inside it', async () => {
      vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
      vi.mocked(resolveProjectOrganization).mockResolvedValue(ORG_ID)
      vi.mocked(buildMemoryDigests).mockResolvedValue(digests('PROJECT_MEMORY v1'))

      const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, REAL_TOKEN))

      expect(response.status).toBe(200)
      expect(resolveProjectOrganization).toHaveBeenCalledWith(PROJECT_ID)
      expect(buildMemoryDigests).toHaveBeenCalledWith(PROJECT_ID, ORG_ID, {
      query: undefined,
      readableFolderIds: expect.any(Array),
      admitRestricted: expect.any(Function),
    })
    })

    it('reads nothing at all when the project does not exist', async () => {
      vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
      vi.mocked(resolveProjectOrganization).mockResolvedValue(null)

      const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, REAL_TOKEN))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ digest: null })
      expect(buildMemoryDigests).not.toHaveBeenCalled()
    })

    it('does not consult the project row when the caller already named the tenant', async () => {
      vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
      vi.mocked(buildMemoryDigests).mockResolvedValue(digests(null))

      await GET(makeRequest(`?projectId=${PROJECT_ID}&organizationId=${ORG_ID}`, REAL_TOKEN))

      expect(resolveProjectOrganization).not.toHaveBeenCalled()
    })
  })
})

describe('the decisions the project made about earlier proposals', () => {
  it('ride the digest, after the memory', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(resolveProjectOrganization).mockResolvedValue(ORG_ID)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests('PROJECT_MEMORY v1\n- [decision | high | user_confirmed] "x"'))
    vi.mocked(buildProposalDecisionsBlock).mockResolvedValueOnce('PROPOSAL_DECISIONS v1\n- [abgelehnt | Profil | 2026-09-01] "y"')

    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, REAL_TOKEN))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      digest: 'PROJECT_MEMORY v1\n- [decision | high | user_confirmed] "x"\n\nPROPOSAL_DECISIONS v1\n- [abgelehnt | Profil | 2026-09-01] "y"',
      recalled: null,
      restrictedFoldersServed: [],
    })
    expect(buildProposalDecisionsBlock).toHaveBeenCalledWith(PROJECT_ID, ORG_ID)
  })
})

describe('what a person decided about the drafts this conversation filed', () => {
  it('rides the same digest, scoped to the conversation the caller names', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(resolveProjectOrganization).mockResolvedValue(ORG_ID)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests(null))
    vi.mocked(buildProposalDecisionsBlock).mockResolvedValue(null)
    vi.mocked(buildReviewDecisionsBlock).mockResolvedValue(
      'REVIEW_DECISIONS v1\n- [Änderungen angefordert | Befund | v2] "Die Länge stimmt nicht"',
    )

    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}&conversationId=s_conv_1`, REAL_TOKEN))

    expect(await response.json()).toEqual({
      digest: 'REVIEW_DECISIONS v1\n- [Änderungen angefordert | Befund | v2] "Die Länge stimmt nicht"',
      recalled: null,
      restrictedFoldersServed: [],
    })
    expect(buildReviewDecisionsBlock).toHaveBeenCalledWith('s_conv_1', ORG_ID)
  })

  it('is not asked for at all when the caller has no conversation', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(resolveProjectOrganization).mockResolvedValue(ORG_ID)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests(null))
    vi.mocked(buildProposalDecisionsBlock).mockResolvedValue(null)

    await GET(makeRequest(`?projectId=${PROJECT_ID}`, REAL_TOKEN))
    expect(buildReviewDecisionsBlock).not.toHaveBeenCalled()
  })

  it('hands the turn the notes recalled beyond the standing ones on their own, picked by id (ADR-0204)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(resolveProjectOrganization).mockResolvedValue(ORG_ID)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests('PROJECT_MEMORY v1\n- x', 'RECALLED_MEMORY v1\n- y'))
    vi.mocked(buildProposalDecisionsBlock).mockResolvedValue(null)

    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}`, REAL_TOKEN))

    expect(await response.json()).toMatchObject({ recalled: 'RECALLED_MEMORY v1\n- y' })
  })

  it('costs the turn nothing when the scan breaks', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(resolveProjectOrganization).mockResolvedValue(ORG_ID)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests('PROJECT_MEMORY v1\n- x'))
    vi.mocked(buildProposalDecisionsBlock).mockResolvedValue(null)
    vi.mocked(buildReviewDecisionsBlock).mockRejectedValue(new Error('db down'))

    const response = await GET(makeRequest(`?projectId=${PROJECT_ID}&conversationId=s_conv_1`, REAL_TOKEN))
    expect(await response.json()).toEqual({ digest: 'PROJECT_MEMORY v1\n- x', recalled: null, restrictedFoldersServed: [] })
  })
})

describe('restricted memory in the per-turn digest', () => {
  const DRAWABLE = 'proj_x_raaaaaaaaaaaa'
  const ANSWER_ID = '0b7c6d2e-5f1a-5c3b-9d4e-8f7a6b5c4d3e'
  const options = () => vi.mocked(buildMemoryDigests).mock.calls[0][2] ?? {}

  it("serves an interactive turn the notes its asker may read, admitting each note's folders for the conversation", async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(buildMemoryDigests).mockImplementation(async (_project, _org, opts) => {
      const admitted = await opts?.admitRestricted?.(['folder-secret'])
      return digests(admitted?.has('folder-secret') ? 'PROJECT_MEMORY v1\n- [restricted | decision] "Honorar"' : null)
    })

    const response = await GET(
      makeRequest(
        `?projectId=${PROJECT_ID}&organizationId=${ORG_ID}&conversationId=s_conv_1&userId=user_gf&restrictedCollections=${DRAWABLE}&answerMessageId=${ANSWER_ID}`,
        REAL_TOKEN
      )
    )

    expect(response.status).toBe(200)
    expect(clearanceOfMember).toHaveBeenCalledWith(ORG_ID, 'user_gf', PROJECT_ID)
    expect(options().readableFolderIds).toEqual(['folder-open', 'folder-secret'])
    expect(admitSourceFolders).toHaveBeenCalledWith(
      {
        organizationId: ORG_ID,
        conversationId: 's_conv_1',
        userId: 'user_gf',
        projectId: PROJECT_ID,
        answerMessageId: ANSWER_ID,
      },
      ['folder-secret']
    )
    expect(await response.json()).toMatchObject({ restrictedFoldersServed: ['folder-secret'] })
  })

  it('serves a turn without restricted scope only notes every member may read now, and records nothing', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    let admitted: ReadonlySet<string> | undefined
    vi.mocked(buildMemoryDigests).mockImplementation(async (_project, _org, opts) => {
      admitted = await opts?.admitRestricted?.(['folder-open', 'folder-secret'])
      return digests(null)
    })

    const response = await GET(
      makeRequest(`?projectId=${PROJECT_ID}&organizationId=${ORG_ID}&conversationId=s_conv_1&userId=user_gf`, REAL_TOKEN)
    )

    expect(options().readableFolderIds).toEqual(['folder-open'])
    expect([...(admitted ?? [])]).toEqual(['folder-open'])
    expect(admitSourceFolders).not.toHaveBeenCalled()
    expect(clearanceOfMember).not.toHaveBeenCalled()
    expect(await response.json()).toMatchObject({ restrictedFoldersServed: [] })
  })

  it('serves nothing restricted to an organization-only digest', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', REAL_TOKEN)
    vi.mocked(buildMemoryDigests).mockResolvedValue(digests(null))

    await GET(makeRequest(`?organizationId=${ORG_ID}&restrictedCollections=${DRAWABLE}`, REAL_TOKEN))

    expect(readableFolderIdsFor).not.toHaveBeenCalled()
    expect(options().readableFolderIds).toEqual([])
  })
})

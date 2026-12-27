/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    organizationMembershipId: 'om_1',
    role: 'member',
    email: 'u@example.test',
    permissions: [],
  }),
}))

const acting = vi.hoisted(() => ({ agent: false }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: () => acting.agent }))

vi.mock('@/lib/documents/lifecycle', () => ({
  transitionDocumentVersion: vi.fn(async () => ({ id: 'v1' })),
  toDocumentVersionView: async (_organizationId: string, value: unknown) => value,
}))

vi.mock('@/lib/documents/access', () => ({
  getAccessibleDocument: vi.fn(async (_session: unknown, id: string) => ({ id, projectId: 'p1', folderId: null })),
}))

const PEOPLE = [
  { userId: 'user_anna', name: 'Anna Berger', email: 'anna@example.test' },
  { userId: 'user_max_1', name: 'Max Huber', email: 'max.1@example.test' },
  { userId: 'user_max_2', name: 'Max Huber', email: 'max.2@example.test' },
]

vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(async () => new Map(PEOPLE.map((person) => [person.userId, person]))),
}))
vi.mock('@/lib/authz/project-membership', () => ({
  filterUsersWithProjectPermission: vi.fn(async (_session: unknown, _project: string, ids: string[]) => new Set(ids)),
}))
vi.mock('@/lib/authz/folder-access', () => ({
  filterUsersWhoMayReadFolder: vi.fn(async (_org: string, _project: string, _folder: unknown, ids: string[]) => new Set(ids)),
}))

import { transitionDocumentVersion } from '@/lib/documents/lifecycle'
import { POST } from './route'

const DOC = '11111111-1111-4111-8111-111111111111'
const VERSION = '22222222-2222-4222-8222-222222222222'

const submit = (body: unknown) =>
  POST(
    new Request(`https://example.test/api/documents/${DOC}/versions/${VERSION}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: DOC, versionId: VERSION }) },
  )

const optionsOfCall = () => vi.mocked(transitionDocumentVersion).mock.calls[0][4] as Record<string, unknown>

describe('POST /api/documents/[id]/versions/[versionId]/submit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    acting.agent = false
  })

  it('submits as the person, with the reviewers given by id', async () => {
    const res = await submit({ reviewerUserIds: ['user_anna'] })

    expect(res.status).toBe(200)
    expect(optionsOfCall()).toMatchObject({ reviewerUserIds: ['user_anna'] })
    expect(optionsOfCall()).not.toHaveProperty('actingHuman')
  })

  it('submits as the agent when the agent is the reader', async () => {
    acting.agent = true

    await submit({ reviewerUserIds: [] })

    expect(optionsOfCall()).toMatchObject({ actingHuman: false })
  })

  it('resolves a reviewer named by name among the colleagues who may review', async () => {
    await submit({ reviewer: 'anna berger' })

    expect(optionsOfCall()).toMatchObject({ reviewerUserIds: ['user_anna'] })
  })

  it('resolves a reviewer named by email', async () => {
    await submit({ reviewer: 'max.2@example.test' })

    expect(optionsOfCall()).toMatchObject({ reviewerUserIds: ['user_max_2'] })
  })

  it('refuses an unknown name, and submits nothing', async () => {
    const res = await submit({ reviewer: 'Niemand' })

    expect(res.status).toBe(400)
    expect(transitionDocumentVersion).not.toHaveBeenCalled()
  })

  it('refuses an ambiguous name and asks for the email address', async () => {
    const res = await submit({ reviewer: 'Max Huber' })

    expect(res.status).toBe(400)
    expect(JSON.stringify(await res.json())).toContain('E-Mail')
    expect(transitionDocumentVersion).not.toHaveBeenCalled()
  })

  it('lets ids win over a name', async () => {
    await submit({ reviewerUserIds: ['user_anna'], reviewer: 'Max Huber' })

    expect(optionsOfCall()).toMatchObject({ reviewerUserIds: ['user_anna'] })
  })
})

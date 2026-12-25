/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const PROJECT = '11111111-1111-4111-8111-111111111111'
const FOREIGN_PROJECT = '22222222-2222-4222-8222-222222222222'

const OVERVIEW = {
  id: PROJECT,
  name: 'Haus am Hang',
  collectionName: 'proj_1',
  status: 'active',
  lifecycle: { status: 'active' },
  createdAt: '2026-10-21T13:28:00.000Z',
  profileDisplay: { summary: 'Ein Wohnhaus.', keyFacts: [{ label: 'Nutzung', value: 'Wohnen' }] },
  profile: { facts: {}, goals: {}, unknowns: [], assumptions: {} },
  documentCount: 2,
  totalFileSize: 4096,
  recentDocuments: [],
}

const held = vi.hoisted(() => ({ permissions: [] as string[], roster: [] as { id: string; name: string; may: string[] }[] }))
const listUsers = vi.hoisted(() => vi.fn())

vi.mock('@/lib/projects/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/projects/repository')>()),
  findProjectTenancy: vi.fn(async (id: string) => ({ organizationId: id === PROJECT ? 'org_1' : 'org_2', status: 'active', deletedAt: null })),
  findProjectWorkosResourceId: vi.fn(async () => null),
}))
vi.mock('@/lib/projects/overview-query', () => ({
  getProjectOverviewData: vi.fn(async (id: string, organizationId: string) => (id === PROJECT && organizationId === 'org_1' ? OVERVIEW : null)),
}))
vi.mock('@/lib/projects/overview-reader', () => ({ projectOverviewReader: vi.fn(async () => ({ hiddenFolderIds: [], reader: {} })) }))
vi.mock('@/lib/authz/resource-check', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/resource-check')>()),
  effectiveResourcePermissions: vi.fn(async () => new Set(held.permissions)),
}))
vi.mock('@/lib/authz/org-role-permissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/org-role-permissions')>()),
  rolePermissions: vi.fn(async () => new Set<string>()),
}))
vi.mock('@/lib/workos/client', () => {
  const page = <T>(items: T[]) => ({ autoPagination: async () => items })
  const membership = ({ id }: { id: string }) => ({ id: `om_${id}`, userId: id, role: { slug: 'member' } })
  return {
    getWorkOS: () => ({
      userManagement: {
        listUsers,
        listOrganizationMemberships: async () => page(held.roster.map(membership)),
      },
      authorization: {
        listMembershipsForResourceByExternalId: async ({ permissionSlug }: { permissionSlug: string }) =>
          page(held.roster.filter(({ may }) => may.includes(permissionSlug)).map(membership)),
      },
    }),
  }
})
vi.mock('@/lib/agent-api/telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { runAsActingSession } from '@/lib/agent-api/acting-session'
import { callOperationTool } from '@/lib/agent-api/discovery'
import type { AuthorizedSession } from '@/lib/auth/types'
import { GET } from './route'

const session: AuthorizedSession = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: [],
}
const ctx = { principal: { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] } } as Parameters<typeof callOperationTool>[0]

const read = (query = '', id = PROJECT): Promise<Response> =>
  runAsActingSession(session, () => GET(new Request(`https://grid.test/api/projects/${id}/overview${query}`), { params: Promise.resolve({ id }) }))

async function told(name: string, input: Record<string, unknown>): Promise<string> {
  const result = await callOperationTool(ctx, { name, input })
  return (result.content[0] as { text: string }).text
}

const VIEWS = ['project:view']
const EDITS = ['project:view', 'project:chat', 'project:edit']
const MANAGES = [...EDITS, 'project:manage']

const person = (id: string, name: string, may: string[]) => ({ id, name, may })

beforeEach(() => {
  held.permissions = ['project:view', 'project:members:manage']
  held.roster = [person('user_b', 'Berta Bau', VIEWS), person('user_a', 'Anna Amt', MANAGES), person('user_c', 'Carl Chor', EDITS), person('user_x', 'Xaver Fern', [])]
  listUsers.mockReset()
  listUsers.mockImplementation(async () => ({ autoPagination: async () => held.roster.map(({ id, name }) => ({ id, name, email: `${id}@example.test` })) }))
})

describe('GET /api/projects/[id]/overview with parts', () => {
  it('answers the overview alone, byte for byte, when nothing is asked beside it', async () => {
    expect(await (await read()).text()).toBe(JSON.stringify(OVERVIEW))
    expect(listUsers).not.toHaveBeenCalled()
  })

  it('adds who holds a role on the project, with id, name and role', async () => {
    const response = await read('?include=members')
    expect(await response.json()).toEqual({
      ...OVERVIEW,
      members: {
        people: [
          { userId: 'user_a', name: 'Anna Amt', role: 'project-admin' },
          { userId: 'user_b', name: 'Berta Bau', role: 'project-viewer' },
          { userId: 'user_c', name: 'Carl Chor', role: 'project-editor' },
        ],
        total: 3,
        nextCursor: null,
      },
    })
    expect(listUsers).toHaveBeenCalledWith({ organizationId: 'org_1' })
  })

  it('leaves the people out, and says why, for a person who may open the project but not manage its members', async () => {
    held.permissions = VIEWS
    const response = await read('?include=members')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ...OVERVIEW, membersWithheld: expect.stringMatching(/^The members are left out: .*\.$/) })
    expect(listUsers).not.toHaveBeenCalled()
  })

  it('fails when the directory cannot be read, and does not call it a missing right', async () => {
    listUsers.mockRejectedValue(new Error('directory down'))
    expect((await read('?include=members')).status).toBe(500)
  })

  it.each(['?include=people', '?include=members&include=people'])('refuses %s and names what it takes', async (query) => {
    const response = await read(query)
    expect(response.status).toBe(400)
    expect(JSON.stringify(await response.json())).toContain('members')
    expect(listUsers).not.toHaveBeenCalled()
  })

  it('finds no project of another organization, whatever is asked beside it', async () => {
    for (const query of ['', '?include=members']) expect((await read(query, FOREIGN_PROJECT)).status).toBe(404)
    expect(listUsers).not.toHaveBeenCalled()
  })
})

describe('project-get view overview through the door', () => {
  const asked = { view: 'overview', projectId: PROJECT }

  it('says in one call what the project is and who is on it', async () => {
    const text = await told('project-get', { ...asked, include: ['members'] })
    expect(text).toContain('Project overview "Haus am Hang".')
    expect(text).toContain('Members (3):\nuserId | name | role\nuser_a | Anna Amt | project-admin')
  })

  it('shows the first twenty of many and prints the call that brings the others', async () => {
    held.roster = Array.from({ length: 23 }, (_, at) => person(`user_${at}`, `Person ${String(at).padStart(2, '0')}`, at === 0 ? MANAGES : VIEWS))
    const text = await told('project-get', { ...asked, include: ['members'] })
    expect(text).toContain('Members (20 of 23):')
    expect(text).toContain('Person 19')
    expect(text).not.toContain('Person 20')

    const line = /^More: (?:read|change|delete)-operation (\{.*\})$/m.exec(text)?.[1] ?? ''
    const call = JSON.parse(line) as { name: string; input: Record<string, unknown> }
    expect(call).toEqual({ name: 'people-list', input: { of: 'project-members', projectId: PROJECT, cursor: '20' } })
    const rest = await told(call.name, call.input)
    expect([...rest.matchAll(/Person \d\d/g)].map(([name]) => name)).toEqual(['Person 20', 'Person 21', 'Person 22'])
  })

  it('refuses an unknown part with the ones it takes', async () => {
    const text = await told('project-get', { ...asked, include: ['people'] })
    expect(text).toBe('Not run: project-get view overview takes one of members for "include[0]", not "people".')
    expect(listUsers).not.toHaveBeenCalled()
  })

  it('points a person who may not see the members to the people on the record, with a call that runs', async () => {
    held.permissions = VIEWS
    const text = await told('project-get', { ...asked, include: ['members'] })
    expect(text).toContain('Project overview "Haus am Hang".')
    expect(text).toMatch(/^The members are left out: .*\.$/m)
    expect(text).toContain(`The people on its record: read-operation {"name":"project-get","input":{"view":"record","projectId":"${PROJECT}"}}`)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { permissionsOnProject } from '@/lib/authz/projects'
import { listProjects } from '@/lib/projects/service'
import { getUserPreferences } from '@/lib/user-preferences/service'
import { featuresHeldBy, holderAnywhere } from './held'
import { offersInProject, offersTo } from './offers-of'

vi.mock('@/lib/authz/projects', () => ({ permissionsOnProject: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ listProjects: vi.fn() }))
vi.mock('@/lib/user-preferences/service', () => ({ getUserPreferences: vi.fn() }))

const session = { featureFlags: ['skills', 'task-automation', 'agent-authored-documents'], permissions: [] as string[] } as AuthorizedSession
const ROLES: Record<string, string[]> = { read: ['project:view'], write: ['project:documents:write', 'project:edit'], run: ['project:edit', 'project:skills:manage'] }

beforeEach(() => {
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.mocked(permissionsOnProject).mockImplementation(async (_, id) => new Set(ROLES[id]))
  vi.mocked(getUserPreferences).mockResolvedValue({})
})
afterEach(() => vi.unstubAllEnvs())

const inProjects = (...projects: { id: string; status: string }[]) =>
  vi.mocked(listProjects).mockResolvedValue(projects as Awaited<ReturnType<typeof listProjects>>)

describe('the features a person has', () => {
  it('counts what they may do in any project that is still open', async () => {
    inProjects({ id: 'read', status: 'active' }, { id: 'write', status: 'active' })
    expect(featuresHeldBy(await holderAnywhere(session))).toContain('docs.filing')
    inProjects({ id: 'read', status: 'active' }, { id: 'write', status: 'closed' })
    expect(featuresHeldBy(await holderAnywhere(session))).not.toContain('docs.filing')
  })

  it('needs the flag as well as the permission', async () => {
    inProjects({ id: 'run', status: 'active' })
    expect(featuresHeldBy(await holderAnywhere(session))).toContain('automation.tasks')
    expect(featuresHeldBy(await holderAnywhere({ ...session, featureFlags: ['skills'] }))).not.toContain('automation.tasks')
  })
})

describe('what is offered', () => {
  it('goes by what the person may do in the project they are in', async () => {
    expect(await offersInProject(session, 'read')).toEqual([])
    expect(await offersInProject(session, 'write')).toEqual(['docs.annotations', 'docs.agent_authored'])
    expect(await offersInProject(session, 'run')).toContain('automation.tasks')
  })

  it('leaves out, outside a project, what only a project grants', async () => {
    expect((await offersTo(session)).held).toEqual([])
  })
})

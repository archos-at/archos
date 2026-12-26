/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/features/offers-of', () => ({ offersTo: vi.fn(async () => ({ held: [], standing: {} })) }))
vi.mock('@/lib/auth/session', () => ({
  getUserSession: vi.fn(async () => ({
    userId: 'user_1',
    organizationId: 'org_1',
    email: 'a@example.com',
    name: null,
    role: 'member',
    permissions: [],
  })),
}))
vi.mock('@/lib/authz/nav', () => ({ getNavFlags: vi.fn(async () => ({ canManagePlatform: true })) }))
vi.mock('@/lib/projects/service', () => ({ listProjects: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({ lastProjectActivityByUser: vi.fn(async () => ({})) }))
vi.mock('@/lib/project-intake/repository', () => ({ listOpenIntakes: vi.fn(async () => []) }))
vi.mock('@/lib/organizations/service', () => ({
  getOrganizationDisplayName: vi.fn(async () => 'Studio Nord'),
  switchableOrganizations: vi.fn(async () => []),
}))
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn(async () => null) }))
vi.mock('@/lib/organizations/home-country-row', () => ({ ensureOrganizationRow: vi.fn(async () => undefined) }))
vi.mock('@/lib/onboarding/tour-eligibility', () => ({
  resolveTourEligibility: vi.fn(async () => ({ welcome: false, project: false })),
}))
vi.mock('@/lib/release-notes/summary-notice', () => ({ resolveWhatsNewNotice: vi.fn(async () => null) }))
vi.mock('@/lib/person-inks/repository', () => ({ officeInks: vi.fn(async () => ({})) }))

import { MissingTenantContextError } from '@/lib/db/tenant-context'
import { listProjects } from '@/lib/projects/service'
import { makeProject } from '@/test-utils/db-fixtures'
import { resolveShellChrome } from './chrome'

beforeEach(() => {
  vi.mocked(listProjects).mockReset()
})

describe('the projects the shell is drawn with', () => {
  it('are told apart: an office without projects, and a list that could not be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(listProjects).mockResolvedValueOnce([])
    expect(await resolveShellChrome()).toMatchObject({ projects: [], projectsFailed: false })
    expect(warn).not.toHaveBeenCalled()

    const down = new Error('connection terminated')
    vi.mocked(listProjects).mockRejectedValueOnce(down)
    expect(await resolveShellChrome()).toMatchObject({
      projects: [],
      projectsFailed: true,
      organizationName: 'Studio Nord',
      navFlags: { canManagePlatform: true },
    })
    expect(warn).toHaveBeenCalledWith('[best-effort] shell projects failed:', down)
    warn.mockRestore()
  })

  it('come with the list when it was read', async () => {
    vi.mocked(listProjects).mockResolvedValueOnce([makeProject({ id: 'p1', name: 'Wohnbau' })])
    const chrome = await resolveShellChrome()
    expect(chrome.projects.map((project) => project.id)).toEqual(['p1'])
    expect(chrome.projectsFailed).toBe(false)
  })

  it('are not guessed at when the read ran outside the caller’s organization', async () => {
    vi.mocked(listProjects).mockRejectedValueOnce(new MissingTenantContextError())
    await expect(resolveShellChrome()).rejects.toBeInstanceOf(MissingTenantContextError)
  })
})

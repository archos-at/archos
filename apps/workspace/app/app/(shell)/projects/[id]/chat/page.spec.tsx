import type { ReactElement } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const elsewhere = vi.hoisted(() => vi.fn())
const redirect = vi.hoisted(() => vi.fn((href: string) => { throw new Error(`NEXT_REDIRECT ${href}`) }))
const standing = vi.hoisted(() => vi.fn())
const cookieNames = vi.hoisted(() => new Set<string>())
vi.mock('next/navigation', () => ({ redirect }))
vi.mock('next/headers', () => ({ cookies: async () => ({ has: (name: string) => cookieNames.has(name) }) }))
vi.mock('@/lib/auth/session', () => ({
  getUserSession: async () => ({ organizationId: 'org-1', organizationMembershipId: 'm-1', userId: 'u-1', name: 'Anna Berger' }),
}))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: () => true }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({})) }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn(async () => ({ name: 'Holzbau Wien' })) }))
vi.mock('@/lib/conversations/chat-route', () => ({ chatRouteElsewhere: elsewhere }))
vi.mock('@/lib/db/tenant-context', () => ({ runWithTenantSlot: (fn: () => unknown) => fn() }))
vi.mock('@/lib/projects/project-standing', () => ({ getProjectStanding: standing }))
vi.mock('./project-chat-client', () => ({ ProjectChatClient: () => null }))

import ProjectChatPage from './page'

const open = (session?: string) =>
  ProjectChatPage({ params: Promise.resolve({ id: 'p1' }), searchParams: Promise.resolve(session ? { session } : {}) })

beforeEach(() => {
  elsewhere.mockReset()
  standing.mockReset().mockResolvedValue({ projectId: 'p1', newDocuments: { total: 0, newest: [] }, openPoints: 1 })
  redirect.mockClear()
})

describe('a project’s chat page renders only a chat of that project (the owner’s report from staging, 2026-11-24)', () => {
  test('the personal chat „dere“ named by ?session= is sent to the personal chat, never rendered here', async () => {
    elsewhere.mockResolvedValue('/app/personal/chat?session=s_dere')

    await expect(open('s_dere')).rejects.toThrow('NEXT_REDIRECT')
    expect(elsewhere).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), 's_dere', 'p1')
    expect(redirect).toHaveBeenCalledWith('/app/personal/chat?session=s_dere')
  })

  test('its own chat, or none, renders', async () => {
    elsewhere.mockResolvedValue(null)
    await expect(open('s_a')).resolves.toBeTruthy()
    await expect(open()).resolves.toBeTruthy()
    expect(redirect).not.toHaveBeenCalled()
  })
})

describe('the server tells the chat whether this side resumes one, so its first paint is the final one', () => {
  const arrivalOf = async (search: Record<string, string>) => {
    elsewhere.mockResolvedValue(null)
    const page = (await ProjectChatPage({ params: Promise.resolve({ id: 'p1' }), searchParams: Promise.resolve(search) })) as {
      props: { arrival: { resumes: boolean; greetingName: string | null; standing: ReactElement | null } }
    }
    return page.props.arrival
  }

  beforeEach(() => cookieNames.clear())

  test('no chat to resume on this project: the greeting', async () => {
    cookieNames.add('chat_resume.p2')
    expect(await arrivalOf({})).toMatchObject({ resumes: false, greetingName: 'Anna Berger' })
  })

  test('a chat to resume on this project: the skeleton, unless a new chat was asked for', async () => {
    cookieNames.add('chat_resume.p1')
    expect((await arrivalOf({})).resumes).toBe(true)
    expect((await arrivalOf({ new: '1' })).resumes).toBe(false)
  })

  test('what waits in the project is read for an empty chat, never for a link to one', async () => {
    expect((await arrivalOf({ new: '1' })).standing?.props).toMatchObject({ standing: { openPoints: 1 } })
    standing.mockClear()
    expect((await arrivalOf({ session: 's_a' })).standing).toBeNull()
    expect(standing).not.toHaveBeenCalled()
  })

  test('a failed read of it leaves the chat without launchers', async () => {
    standing.mockRejectedValue(new Error('down'))
    expect((await arrivalOf({})).standing).toBeNull()
  })

  test('a link to a chat: the skeleton', async () => {
    expect((await arrivalOf({ session: 's_a' })).resumes).toBe(true)
  })
})

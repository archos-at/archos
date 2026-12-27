/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requireProjectAccess = vi.fn()
vi.mock('./projects', () => ({
  requireProjectAccess: (...args: unknown[]) => requireProjectAccess(...args),
}))

const hasPlatformPermission = vi.fn()
vi.mock('./platform', () => ({
  hasPlatformPermission: (...args: unknown[]) => hasPlatformPermission(...args),
}))

import { authorize, can } from './decide'
import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { UserSession } from '@/lib/auth/types'

const session = (overrides: Partial<UserSession> = {}): UserSession =>
  ({
    userId: 'user_1',
    email: 'a@b.c',
    name: 'A',
    accessToken: 'token',
    organizationId: 'org_1',
    organizationMembershipId: 'om_1',
    role: 'member',
    permissions: [],
    featureFlags: null,
    ...overrides,
  }) as UserSession

const PROJECT = { type: 'project', id: 'proj_1' } as const

beforeEach(() => {
  vi.clearAllMocks()
  requireProjectAccess.mockResolvedValue({ role: 'project-viewer' })
  hasPlatformPermission.mockResolvedValue(false)
})

describe('rule 1 — no session, no permission', () => {
  it('never falls through to allow, on any tier', async () => {
    for (const [permission, resource] of [
      ['org:settings:manage', undefined],
      ['platform:settings:manage', undefined],
      ['project:view', PROJECT],
    ] as const) {
      await expect(can(null, permission, resource)).resolves.toBe(false)
    }
  })
})

describe('unknown permissions fail closed', () => {
  it('throws rather than guessing a tier from the slug prefix', async () => {
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      can(session(), 'project:invented' as any, PROJECT)
    ).rejects.toThrow(/not in the catalog/)
  })

  it('refuses a resource tier called without a resource', async () => {
    await expect(can(session(), 'project:view')).rejects.toThrow(/requires a resource/)
  })

  it('refuses a tier it does not decide rather than answering it', async () => {
    await expect(can(session(), 'folder:read' as never, PROJECT)).rejects.toThrow(/does not decide/)
  })
})

describe('claims tiers', () => {
  it('allows from the JWT claim', async () => {
    await expect(can(session({ permissions: ['org:models:manage'] }), 'org:models:manage')).resolves.toBe(true)
  })

  it('denies a role named admin whose token does not carry the permission', async () => {
    await expect(can(session({ role: 'admin', permissions: [] }), 'org:models:manage')).resolves.toBe(false)
  })

  it('routes the platform tier through the PER-PERMISSION check', async () => {
    hasPlatformPermission.mockImplementation(
      async (_s: unknown, permission: string) => permission === 'platform:organizations:view'
    )
    await expect(can(session(), 'platform:organizations:view')).resolves.toBe(true)
    await expect(can(session(), 'platform:settings:manage')).resolves.toBe(false)
    expect(hasPlatformPermission).toHaveBeenCalledWith(
      expect.anything(),
      'platform:settings:manage'
    )
  })

  it('never implies a platform permission from an org role', async () => {
    hasPlatformPermission.mockResolvedValue(false)
    await expect(can(session({ role: 'admin' }), 'platform:settings:manage')).resolves.toBe(false)
  })
})

describe('project tier', () => {
  it('delegates to requireProjectAccess rather than reimplementing it', async () => {
    await expect(can(session(), 'project:view', PROJECT)).resolves.toBe(true)
    expect(requireProjectAccess).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_1' }),
      'proj_1',
      'project:view'
    )
  })

  it('reads a missing grant as no', async () => {
    requireProjectAccess.mockRejectedValue(new NotFoundError())
    await expect(can(session(), 'project:view', PROJECT)).resolves.toBe(false)
  })

  it('denies a session with no active organization', async () => {
    await expect(
      can(session({ organizationId: null } as Partial<UserSession>), 'project:view', PROJECT)
    ).resolves.toBe(false)
    expect(requireProjectAccess).not.toHaveBeenCalled()
  })

  it('propagates a non-authorization error instead of swallowing it as a denial', async () => {
    requireProjectAccess.mockRejectedValue(new Error('database down'))
    await expect(can(session(), 'project:view', PROJECT)).rejects.toThrow('database down')
  })
})

describe('authorize() denial shapes', () => {
  it('throws 403 for claims tiers and 404 for resource tiers', async () => {
    await expect(authorize(session(), 'org:models:manage')).rejects.toBeInstanceOf(ForbiddenError)
    await expect(authorize(session(), 'platform:settings:manage')).rejects.toBeInstanceOf(
      ForbiddenError
    )
    requireProjectAccess.mockRejectedValue(new NotFoundError())
    await expect(authorize(session(), 'project:view', PROJECT)).rejects.toBeInstanceOf(
      NotFoundError
    )
  })
})

describe('a closed project (ADR-0090)', () => {
  it('a write is a denial, not an error, so a capability flag reads false', async () => {
    const { projectClosedError } = await import('@/lib/projects/project-status')
    requireProjectAccess.mockRejectedValue(projectClosedError())
    expect(await can(session(), 'project:documents:write', PROJECT)).toBe(false)
    await expect(authorize(session(), 'project:documents:write', PROJECT)).rejects.toBeInstanceOf(NotFoundError)
  })
})

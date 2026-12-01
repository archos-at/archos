/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = {
  userId: 'owner-1',
  organizationId: 'org_platform',
  email: 'owner@grid.com',
  role: 'org-platform-owner',
  permissions: [] as string[],
}

vi.mock('@/lib/auth/session', () => ({ getUserSession: async () => session }))
const requirePlatformPermission = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/authz/platform', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/authz/platform')>()
  return {
    ...original,
    requirePlatformPermission: (s: unknown) => requirePlatformPermission(s),
    getPlatformOrganizationId: vi.fn().mockResolvedValue('org_platform'),
  }
})

const recordAuditEvent = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: (e: unknown) => recordAuditEvent(e) }))

vi.mock('@/lib/model-config/backend-defaults', () => ({
  getWorkflowGroupReasoningEfforts: vi
    .fn()
    .mockResolvedValue({ small: 'none', agent: 'medium' }),
}))

const listPlatformReasoningEfforts = vi.fn()
const savePlatformReasoningEfforts = vi.fn()
vi.mock('@/lib/reasoning-settings/service', () => ({
  listPlatformReasoningEfforts: () => listPlatformReasoningEfforts(),
  savePlatformReasoningEfforts: (input: unknown) => savePlatformReasoningEfforts(input),
}))

const put = (body: unknown): Request =>
  new Request('http://localhost/api/platform/reasoning-efforts', {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

describe('/api/platform/reasoning-efforts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requirePlatformPermission.mockResolvedValue(undefined)
    listPlatformReasoningEfforts.mockResolvedValue([
      {
        agentGroup: 'agent',
        effort: 'low',
        note: 'cheaper pilot',
        updatedBy: 'owner-1',
        updatedByEmail: 'owner@grid.com',
        updatedAt: new Date('2026-08-01T00:00:00Z'),
      },
    ])
    savePlatformReasoningEfforts.mockImplementation(
      async (input: { efforts: Record<string, string> }) =>
        Object.entries(input.efforts).map(([agentGroup, effort]) => ({
          agentGroup,
          effort,
          note: null,
          updatedBy: 'owner-1',
          updatedByEmail: 'owner@grid.com',
          updatedAt: new Date('2026-08-01T00:00:00Z'),
        }))
    )
  })

  it('GET leaves a retired group out, so the page never sends it back', async () => {
    listPlatformReasoningEfforts.mockResolvedValue([
      {
        agentGroup: 'intent',
        effort: 'low',
        note: null,
        updatedBy: 'owner-1',
        updatedByEmail: 'owner@grid.com',
        updatedAt: new Date('2026-08-01T00:00:00Z'),
      },
    ])
    const { GET } = await import('./route')
    const body = (await (await GET(new Request('http://localhost/api/platform/reasoning-efforts'))).json()) as {
      efforts: Record<string, unknown>
    }
    expect(body.efforts).toEqual({})
  })

  it('GET returns the registry, the pinned efforts and the workflow fallback', async () => {
    const { GET } = await import('./route')
    const res = await GET(new Request('http://localhost/api/platform/reasoning-efforts'))

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.efforts.agent).toMatchObject({ effort: 'low', note: 'cheaper pilot' })
    expect(body.workflowEfforts).toEqual({ small: 'none', agent: 'medium' })
    expect(body.agentGroups.length).toBeGreaterThan(0)
  })

  it('GET is refused for a non-platform-owner', async () => {
    const { PlatformAccessDeniedError } = await import('@/lib/authz/platform')
    requirePlatformPermission.mockRejectedValue(new PlatformAccessDeniedError())
    const { GET } = await import('./route')

    expect((await GET(new Request('http://localhost/api/platform/reasoning-efforts'))).status).toBe(
      403
    )
  })

  it('PUT saves a valid effort set', async () => {
    const { PUT } = await import('./route')
    const res = await PUT(
      put({ efforts: { vision: 'none', agent: 'xhigh' }, note: 'tuning' })
    )

    expect(res.status).toBe(200)
    expect(savePlatformReasoningEfforts).toHaveBeenCalledWith(
      expect.objectContaining({
        efforts: { vision: 'none', agent: 'xhigh' },
        note: 'tuning',
        actorUserId: 'owner-1',
      })
    )
    expect((await res.json()).efforts.agent.effort).toBe('xhigh')
  })

  it('PUT refuses an effort for the small slot, whose jobs keep their own', async () => {
    const { PUT } = await import('./route')
    const res = await PUT(put({ efforts: { small: 'high' } }))

    expect(res.status).toBe(400)
    expect(savePlatformReasoningEfforts).not.toHaveBeenCalled()
  })

  it('PUT rejects a provider-native tier name', async () => {
    const { PUT } = await import('./route')
    const res = await PUT(put({ efforts: { agent: 'max' } }))

    expect(res.status).toBe(400)
    expect(savePlatformReasoningEfforts).not.toHaveBeenCalled()
  })

  it('PUT rejects an unknown agent group', async () => {
    const { PUT } = await import('./route')
    const res = await PUT(put({ efforts: { not_a_group: 'low' } }))

    expect(res.status).toBe(400)
    expect(savePlatformReasoningEfforts).not.toHaveBeenCalled()
  })

  it('PUT treats an empty set as a clear, not a no-op', async () => {
    const { PUT } = await import('./route')
    const res = await PUT(put({ efforts: {} }))

    expect(res.status).toBe(200)
    expect(savePlatformReasoningEfforts).toHaveBeenCalledWith(
      expect.objectContaining({ efforts: {} })
    )
  })

  it('PUT audits the fleet-wide change', async () => {
    const { PUT } = await import('./route')
    await PUT(put({ efforts: { vision: 'minimal' } }))

    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'platform.reasoning_efforts.updated',
        organizationId: 'org_platform',
        metadata: { vision: 'minimal' },
      })
    )
  })

  it('PUT is refused for a non-platform-owner', async () => {
    const { PlatformAccessDeniedError } = await import('@/lib/authz/platform')
    requirePlatformPermission.mockRejectedValue(new PlatformAccessDeniedError())
    const { PUT } = await import('./route')

    expect((await PUT(put({ efforts: { small: 'low' } }))).status).toBe(403)
    expect(savePlatformReasoningEfforts).not.toHaveBeenCalled()
  })
})

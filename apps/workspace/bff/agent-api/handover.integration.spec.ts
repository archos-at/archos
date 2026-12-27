/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/agent-api/handover.integration.spec.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserSession } from '@/lib/auth/types'

const audit = vi.hoisted(() => ({ record: vi.fn(async (..._args: unknown[]): Promise<void> => undefined) }))
const held = vi.hoisted(() => ({ permissions: new Set<string>() }))

vi.mock('@/lib/audit/platform-event', () => ({ recordPlatformAuditEvent: audit.record, recordPlatformAuditEventOrThrow: audit.record }))
vi.mock('@/lib/authz/platform', () => ({
  hasPlatformPermission: async (_session: unknown, permission: string) => held.permissions.has(permission),
}))

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const person = (name: string) => ({ userId: `user_${name}_${RUN}`, email: `${name}@example.test` }) as unknown as UserSession

describe.skipIf(!url)('what a platform operator hands over, against live Postgres', () => {
  let handover: typeof import('./handover')
  const owner = person('owner')

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    handover = await import('./handover')
  })
  beforeEach(() => {
    audit.record.mockClear()
    held.permissions = new Set(['platform:settings:manage'])
  })
  afterAll(async () => {
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  it('is off until the person switches it on, holds for that act and person alone, and ends when taken back', async () => {
    expect((await handover.handoversOf(owner.userId)).handovers.map((each) => each.handedOver)).toEqual([false, false, false])
    expect(await handover.isHandedOver(owner, 'fleet_settings')).toBe(false)

    const given = await handover.setHandover(owner, 'fleet_settings', true)
    expect(given.handovers.find((each) => each.act === 'fleet_settings')).toMatchObject({ handedOver: true, since: expect.any(String) })
    expect(await handover.isHandedOver(owner, 'fleet_settings')).toBe(true)
    expect(await handover.isHandedOver(owner, 'knowledge_publish')).toBe(false)
    expect(await handover.isHandedOver(owner, 'knowledge_approve')).toBe(false)
    expect(await handover.isHandedOver(person('colleague'), 'fleet_settings')).toBe(false)

    await handover.setHandover(owner, 'fleet_settings', true)
    await handover.setHandover(owner, 'fleet_settings', false)
    expect(await handover.isHandedOver(owner, 'fleet_settings')).toBe(false)
    expect(audit.record.mock.calls.map(([event]) => event)).toEqual([
      expect.objectContaining({ action: 'platform.handover.changed', targetId: 'fleet_settings', metadata: { handedOver: true } }),
      expect.objectContaining({ action: 'platform.handover.changed', targetId: 'fleet_settings', metadata: { handedOver: false } }),
    ])
  })

  it('hands nothing over that the audit log did not take', async () => {
    const unrecorded = person('unrecorded')
    audit.record.mockRejectedValueOnce(new Error('WorkOS is down'))
    await expect(handover.setHandover(unrecorded, 'fleet_settings', true)).rejects.toThrow('WorkOS is down')
    expect(await handover.isHandedOver(unrecorded, 'fleet_settings')).toBe(false)
  })

  it('stops with the role that may give it', async () => {
    await handover.setHandover(owner, 'knowledge_publish', true)
    expect(await handover.isHandedOver(owner, 'knowledge_approve')).toBe(false)
    await handover.setHandover(owner, 'knowledge_approve', true)
    expect(await handover.isHandedOver(owner, 'knowledge_approve')).toBe(true)
    held.permissions = new Set(['platform:knowledge:review'])
    expect(await handover.isHandedOver(owner, 'knowledge_publish')).toBe(false)
    expect(await handover.isHandedOver(owner, 'knowledge_approve')).toBe(false)
  })

  it('takes no switch from an agent, whatever yes it carries', async () => {
    const { runAsActingSession } = await import('./acting-session')
    const stranger = person('stranger')
    const byAgent = runAsActingSession(stranger as never, () => handover.setHandover(stranger, 'fleet_settings', true), 'agent', { decisionSource: 'elicitation' })
    await expect(byAgent).rejects.toMatchObject({ code: 'IN_THE_APP_ONLY' })
    expect(await handover.isHandedOver(stranger, 'fleet_settings')).toBe(false)
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const chatModelName = vi.fn()
vi.mock('@/lib/model-config/chat-model', () => ({ chatModelName: (id: string): unknown => chatModelName(id) }))
vi.mock('@/lib/model-config/org-catalog', () => ({ isZdrApplicableForOrg: async (): Promise<boolean> => true }))
vi.mock('@/lib/organizations/service', () => ({ isZdrOnlyForOrg: async (): Promise<boolean> => true }))

import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { officeFacts } from './office-facts'

const caller = (...permissions: string[]) => ({ organizationId: 'org_1', role: 'admin', permissions })

beforeEach(() => {
  chatModelName.mockReset()
  chatModelName.mockResolvedValue({ model: 'Large 5', maker: 'Lab' })
})

describe('who answers the office, on the office page', () => {
  it("is named, from the caller's own organization, for whoever may manage its models", async () => {
    const facts = await officeFacts(caller(ORG_PERMISSIONS.settingsManage, ORG_PERMISSIONS.modelsManage), 'de')
    expect(facts.answeredBy).toEqual({ model: 'Large 5', maker: 'Lab' })
    expect(chatModelName).toHaveBeenCalledWith('org_1')
  })

  it('is not even looked up for an administrator who may not see the models', async () => {
    const facts = await officeFacts(caller(ORG_PERMISSIONS.settingsManage), 'de')
    expect(facts.answeredBy).toBeNull()
    expect(facts.providersKeepNothing).toBe(true)
    expect(chatModelName).not.toHaveBeenCalled()
  })

  it('stays unknown where the model cannot be told', async () => {
    chatModelName.mockResolvedValue(null)
    expect((await officeFacts(caller(ORG_PERMISSIONS.modelsManage), 'en')).answeredBy).toBeNull()
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const officeModels = vi.fn()
vi.mock('@/lib/model-config/office-models', () => ({ officeModels: (id: string): unknown => officeModels(id) }))
vi.mock('@/lib/model-config/org-catalog', () => ({ isZdrApplicableForOrg: async (): Promise<boolean> => true }))
vi.mock('@/lib/organizations/service', () => ({ isZdrOnlyForOrg: async (): Promise<boolean> => true }))

import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { officeFacts } from './office-facts'

const caller = (...permissions: string[]) => ({ organizationId: 'org_1', role: 'admin', permissions })

const MODELS = { makers: [{ company: 'Lab', seatCountryId: 'AT' }], modelsWithoutMaker: [], throughPlatformProvider: true }

beforeEach(() => {
  officeModels.mockReset()
  officeModels.mockResolvedValue(MODELS)
})

describe('which companies’ models the office uses, on the office page', () => {
  it("is named, from the caller's own organization, for whoever may manage its models", async () => {
    const facts = await officeFacts(caller(ORG_PERMISSIONS.settingsManage, ORG_PERMISSIONS.modelsManage), 'de')
    expect(facts.models).toEqual(MODELS)
    expect(officeModels).toHaveBeenCalledWith('org_1')
  })

  it('is not even looked up for an administrator who may not see the models', async () => {
    const facts = await officeFacts(caller(ORG_PERMISSIONS.settingsManage), 'de')
    expect(facts.models).toBeNull()
    expect(facts.providersKeepNothing).toBe(true)
    expect(officeModels).not.toHaveBeenCalled()
  })

  it('stays unknown where the models cannot be told', async () => {
    officeModels.mockResolvedValue(null)
    expect((await officeFacts(caller(ORG_PERMISSIONS.modelsManage), 'en')).models).toBeNull()
  })
})

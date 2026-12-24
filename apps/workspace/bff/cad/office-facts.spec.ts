/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const officeModels = vi.fn()
vi.mock('@/lib/model-config/office-models', () => ({ officeModels: (id: string): unknown => officeModels(id) }))
const zdrCoverage = vi.fn()
vi.mock('@/lib/model-config/org-catalog', () => ({ isZdrApplicableForOrg: async (): Promise<boolean> => true }))
vi.mock('@/lib/model-config/zdr-coverage', () => ({
  getZdrCoverage: (id: string): unknown => zdrCoverage(id),
  UNKNOWN_COVERAGE: { status: 'unknown', blockedGroups: [], unresolvedGroups: [] },
}))
vi.mock('@/lib/organizations/service', () => ({ isZdrOnlyForOrg: async (): Promise<boolean> => true }))
const modelGatewayOf = vi.fn()
vi.mock('@/lib/model-config/model-gateway', () => ({ modelGatewayOf: (id: string): unknown => modelGatewayOf(id) }))

import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { officeFacts } from './office-facts'

const caller = (...permissions: string[]) => ({ organizationId: 'org_1', role: 'admin', permissions })

const MODELS = { makers: [{ company: 'Lab', seatCountryId: 'AT' }], modelsWithoutMaker: [] }

beforeEach(() => {
  officeModels.mockReset()
  officeModels.mockResolvedValue(MODELS)
  zdrCoverage.mockReset()
  zdrCoverage.mockResolvedValue({ status: 'checked', blockedGroups: [], unresolvedGroups: [] })
  modelGatewayOf.mockReset()
  modelGatewayOf.mockResolvedValue(GATEWAY)
})

const GATEWAY = { company: 'Gate, Inc.', seatCountryId: 'US' }

describe('what every question passes on the office page', () => {
  it('is the gateway, for the caller’s own organization, also for whoever may not see the models', async () => {
    expect((await officeFacts(caller(ORG_PERMISSIONS.settingsManage), 'de')).gateway).toEqual(GATEWAY)
    expect(modelGatewayOf).toHaveBeenCalledWith('org_1')
  })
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
    expect(facts.keeping).toEqual({ kind: 'met' })
    expect(officeModels).not.toHaveBeenCalled()
  })

  it('stays unknown where the models cannot be told', async () => {
    officeModels.mockResolvedValue(null)
    expect((await officeFacts(caller(ORG_PERMISSIONS.modelsManage), 'en')).models).toBeNull()
  })
})

describe('what the office page says the providers keep', () => {
  it('comes from the same check as the AI settings, for the caller’s own organization', async () => {
    zdrCoverage.mockResolvedValue({
      status: 'checked',
      blockedGroups: [
        { group: 'small', modelId: 'lab/a', source: 'org', reason: 'not_zdr' },
        { group: 'small', modelId: 'lab/b', source: 'org', reason: 'not_zdr' },
      ],
      unresolvedGroups: [],
    })
    expect((await officeFacts(caller(ORG_PERMISSIONS.settingsManage, ORG_PERMISSIONS.modelsManage), 'de')).keeping).toEqual({ kind: 'refused', count: 2, models: ['A', 'B'] })
    expect(zdrCoverage).toHaveBeenCalledWith('org_1')
  })

  it('counts the refused models for an administrator who may not see the models, without naming them', async () => {
    zdrCoverage.mockResolvedValue({ status: 'checked', blockedGroups: [{ group: 'small', modelId: 'lab/a', source: 'org', reason: 'not_zdr' }], unresolvedGroups: [] })
    expect((await officeFacts(caller(ORG_PERMISSIONS.settingsManage), 'de')).keeping).toEqual({ kind: 'refused', count: 1, models: null })
  })

  it.each([
    ['the list of providers that keep nothing cannot be read', () => zdrCoverage.mockResolvedValue({ status: 'unknown', blockedGroups: [], unresolvedGroups: [] })],
    ['the check fails outright', () => zdrCoverage.mockRejectedValue(new Error('down'))],
  ])('says it cannot be checked for every model, never that it is met, when %s', async (_case, fail) => {
    fail()
    expect((await officeFacts(caller(ORG_PERMISSIONS.settingsManage), 'de')).keeping).toEqual({ kind: 'models-unchecked' })
  })
})

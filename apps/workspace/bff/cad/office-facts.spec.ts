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
vi.mock('@/lib/model-config/model-gateway', () => ({ modelGatewayOf: async () => ({ company: 'Gate, Inc.', seatCountryId: 'US' }) }))

import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { officeFacts } from './office-facts'

const caller = (...permissions: string[]) => ({ organizationId: 'org_1', role: 'admin', permissions })
const refused = { status: 'checked', blockedGroups: [{ group: 'small', modelId: 'lab/a', source: 'org', reason: 'not_zdr' }], unresolvedGroups: [] }

beforeEach(() => {
  officeModels.mockReset().mockResolvedValue({ makers: [{ company: 'Lab', seatCountryId: 'AT' }], modelsWithoutMaker: [] })
  zdrCoverage.mockReset().mockResolvedValue({ status: 'checked', blockedGroups: [], unresolvedGroups: [] })
})

describe('what the office page says of the models', () => {
  it('names them only to whoever may manage them, and only counts what keeping refuses otherwise', async () => {
    zdrCoverage.mockResolvedValue(refused)
    expect((await officeFacts(caller(ORG_PERMISSIONS.settingsManage, ORG_PERMISSIONS.modelsManage), 'de')).keeping).toEqual({ kind: 'refused', count: 1, models: ['A'] })
    const admin = await officeFacts(caller(ORG_PERMISSIONS.settingsManage), 'de')
    expect(admin).toMatchObject({ models: null, keeping: { kind: 'refused', count: 1, models: null } })
    expect(officeModels).toHaveBeenCalledTimes(1)
  })

  it('never says the providers keep nothing when that cannot be checked', async () => {
    zdrCoverage.mockRejectedValue(new Error('down'))
    expect((await officeFacts(caller(ORG_PERMISSIONS.settingsManage), 'de')).keeping).toEqual({ kind: 'models-unchecked' })
  })
})

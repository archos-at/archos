/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getActiveCredentialProvider = vi.fn()
vi.mock('@/lib/llm-credentials/service', () => ({
  getActiveCredentialProvider: (id: string): unknown => getActiveCredentialProvider(id),
}))

import { SUBPROCESSOR_PAGE } from '@/lib/legal/content/subprocessors.generated'
import { modelGateway } from '@/lib/legal'
import { modelGatewayOf } from './model-gateway'

const { company, seatCountryId, credentialProvider } = modelGateway()

beforeEach(() => {
  getActiveCredentialProvider.mockReset()
  getActiveCredentialProvider.mockResolvedValue(null)
})

describe('the gateway every question passes on its way to a model', () => {
  it('is the company the list of processors names, from the same register', () => {
    for (const locale of ['de', 'en'] as const) expect(SUBPROCESSOR_PAGE[locale].processors.rows.map(([name]) => name)).toContain(company)
  })

  it('stands between the office and the models on the platform’s key and on an own key to the gateway, asked for the caller’s organization', async () => {
    expect(await modelGatewayOf('org_1')).toEqual({ company, seatCountryId })
    expect(getActiveCredentialProvider).toHaveBeenCalledWith('org_1')
    getActiveCredentialProvider.mockResolvedValue(credentialProvider)
    expect(await modelGatewayOf('org_1')).toEqual({ company, seatCountryId })
  })

  it('is left out where the office’s own key reaches a model without it', async () => {
    getActiveCredentialProvider.mockResolvedValue('custom')
    expect(await modelGatewayOf('org_1')).toBeNull()
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getActiveCredentialProvider = vi.fn()
vi.mock('@/lib/llm-credentials/service', () => ({
  getActiveCredentialProvider: (id: string): unknown => getActiveCredentialProvider(id),
}))
const getActiveModelOverrides = vi.fn()
vi.mock('./service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./service')>()),
  getActiveModelOverrides: (id: string): unknown => getActiveModelOverrides(id),
}))
const getGroupDefaultSources = vi.fn()
const getWorkflowLlmBaseUrls = vi.fn()
vi.mock('./backend-defaults', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-defaults')>()),
  getGroupDefaultSources: (): unknown => getGroupDefaultSources(),
  getWorkflowLlmBaseUrls: (): unknown => getWorkflowLlmBaseUrls(),
}))

const fetchModelCatalog = vi.fn()
vi.mock('./openrouter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./openrouter')>()),
  fetchModelCatalog: (): unknown => fetchModelCatalog(),
}))

import { AGENT_GROUPS } from './agent-groups'
import { officeModels } from './office-models'

const everyRefOn = (baseUrl: string): Record<string, string> =>
  Object.fromEntries(AGENT_GROUPS.flatMap((group) => group.configLlmRefs).map((ref) => [ref, baseUrl]))
const inherited = (models: Record<string, string | null>) =>
  Object.fromEntries(AGENT_GROUPS.map(({ id }) => [id, models[id] ? { model: models[id], source: 'platform' } : { model: null, source: null }]))
const ANTHROPIC = { company: 'Anthropic', seatCountryId: 'US' }
const OPENAI = { company: 'OpenAI', seatCountryId: 'US' }

beforeEach(() => {
  vi.clearAllMocks()
  getActiveCredentialProvider.mockResolvedValue(null)
  getActiveModelOverrides.mockResolvedValue(null)
  getGroupDefaultSources.mockResolvedValue(inherited({ agent: 'anthropic/claude-opus-5.5', small: 'openai/gpt-6-luna', vision: 'openai/gpt-6-luna' }))
  getWorkflowLlmBaseUrls.mockResolvedValue(everyRefOn('https://openrouter.ai/api/v1'))
  fetchModelCatalog.mockRejectedValue(new Error('offline'))
})

describe('the companies behind the office’s models', () => {
  it('names each company once, from the defaults the office inherits, read for the caller’s organization', async () => {
    expect(await officeModels('org_1')).toEqual({ makers: [ANTHROPIC, OPENAI], modelsWithoutMaker: [], throughPlatformProvider: true })
    expect(getActiveModelOverrides).toHaveBeenCalledWith('org_1')
    expect(getActiveCredentialProvider).toHaveBeenCalledWith('org_1')
  })

  it('follows the office’s own choice over the default', async () => {
    getActiveModelOverrides.mockResolvedValue({ agent: 'mistralai/mistral-large', small: 'mistralai/mistral-small', vision: 'mistralai/pixtral' })
    expect((await officeModels('org_1'))?.makers).toEqual([{ company: 'Mistral AI', seatCountryId: 'FR' }])
  })

  it('lists a model whose company no record holds by the name a person reads, beside the companies it knows', async () => {
    getActiveModelOverrides.mockResolvedValue({ vision: 'typesafe/jev-1.13' })
    expect(await officeModels('org_1')).toMatchObject({ makers: [ANTHROPIC, OPENAI], modelsWithoutMaker: ['Jev 1.13'] })
    fetchModelCatalog.mockResolvedValue([{ id: 'typesafe/jev-1.13', name: 'Typesafe: Jev One' }])
    expect(await officeModels('org_1')).toMatchObject({ modelsWithoutMaker: ['Jev One'] })
  })

  it('says the work goes through the platform’s provider only where every model call does, or the office’s own key there', async () => {
    getWorkflowLlmBaseUrls.mockResolvedValue({ ...everyRefOn('https://openrouter.ai/api/v1'), vlm: 'http://127.0.0.1:8795/api/v1' })
    expect((await officeModels('org_1'))?.throughPlatformProvider).toBe(false)
    getActiveCredentialProvider.mockResolvedValue('openrouter')
    expect((await officeModels('org_1'))?.throughPlatformProvider).toBe(true)
    getActiveCredentialProvider.mockResolvedValue('custom')
    expect(await officeModels('org_1')).toMatchObject({ makers: [ANTHROPIC, OPENAI], throughPlatformProvider: false })
  })

  it('is unknown where no model is set', async () => {
    getGroupDefaultSources.mockResolvedValue(inherited({}))
    expect(await officeModels('org_1')).toBeNull()
  })

  it('is unknown, not an error, where the backend cannot be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    getGroupDefaultSources.mockRejectedValue(new Error('backend down'))
    expect(await officeModels('org_1')).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})

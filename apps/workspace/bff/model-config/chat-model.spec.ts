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
import type { OpenRouterModel } from './openrouter'
import { catalogueName, chatModelName } from './chat-model'

const listed = (id: string, name: string): OpenRouterModel => ({
  id,
  name,
  contextLength: 200000,
  promptPrice: 0,
  completionPrice: 0,
  inputModalities: ['text'],
  supportedParameters: ['tools'],
})
const CATALOGUE = [
  listed('lab/large-5', 'Lab: Large 5'),
  listed('lab/small-2', 'Lab: Small 2'),
  listed('other/plain', 'Plain One'),
  listed('other/bare', 'other/bare'),
]
const everyRefOn = (baseUrl: string): Record<string, string> =>
  Object.fromEntries(AGENT_GROUPS.flatMap((group) => group.configLlmRefs).map((ref) => [ref, baseUrl]))
const inheritedChat = (model: string | null) =>
  Object.fromEntries(AGENT_GROUPS.map(({ id }) => [id, id === 'agent' && model ? { model, source: 'platform' } : { model: null, source: null }]))

beforeEach(() => {
  vi.clearAllMocks()
  getActiveCredentialProvider.mockResolvedValue(null)
  getActiveModelOverrides.mockResolvedValue(null)
  getGroupDefaultSources.mockResolvedValue(inheritedChat('lab/large-5'))
  getWorkflowLlmBaseUrls.mockResolvedValue(everyRefOn('https://openrouter.ai/api/v1'))
  fetchModelCatalog.mockResolvedValue(CATALOGUE)
})

describe('the name the catalogue gives a model', () => {
  it('splits the maker from the model', () => {
    expect(catalogueName(CATALOGUE, 'lab/large-5')).toEqual({ model: 'Large 5', maker: 'Lab' })
  })

  it('names the model alone where the catalogue names no maker', () => {
    expect(catalogueName(CATALOGUE, 'other/plain')).toEqual({ model: 'Plain One', maker: null })
  })

  it('names nothing for a model it does not list, or lists only by its id', () => {
    expect(catalogueName(CATALOGUE, 'lab/unlisted')).toBeNull()
    expect(catalogueName(CATALOGUE, 'other/bare')).toBeNull()
  })
})

describe('the model that answers the office in chat', () => {
  it('is the platform default the office inherits', async () => {
    expect(await chatModelName('org_1')).toEqual({ model: 'Large 5', maker: 'Lab' })
    expect(getActiveModelOverrides).toHaveBeenCalledWith('org_1')
    expect(getActiveCredentialProvider).toHaveBeenCalledWith('org_1')
  })

  it("is the office's own choice over the default", async () => {
    getActiveModelOverrides.mockResolvedValue({ agent: 'lab/small-2', vision: 'other/plain' })
    expect(await chatModelName('org_1')).toEqual({ model: 'Small 2', maker: 'Lab' })
  })

  it("is named through the office's own key on the same provider", async () => {
    getActiveCredentialProvider.mockResolvedValue('openrouter')
    getWorkflowLlmBaseUrls.mockRejectedValue(new Error('not asked'))
    expect(await chatModelName('org_1')).toEqual({ model: 'Large 5', maker: 'Lab' })
  })

  it('is unknown where the office sends its questions to another provider', async () => {
    getActiveCredentialProvider.mockResolvedValue('custom')
    expect(await chatModelName('org_1')).toBeNull()
    expect(fetchModelCatalog).not.toHaveBeenCalled()
  })

  it("is unknown where the deployment's chat does not run on the catalogue's provider", async () => {
    getWorkflowLlmBaseUrls.mockResolvedValue(everyRefOn('https://models.example.test/v1'))
    expect(await chatModelName('org_1')).toBeNull()
  })

  it('is unknown where no model is set for chat', async () => {
    getGroupDefaultSources.mockResolvedValue(inheritedChat(null))
    expect(await chatModelName('org_1')).toBeNull()
  })

  it('is unknown where the catalogue does not list it', async () => {
    getActiveModelOverrides.mockResolvedValue({ agent: 'lab/unlisted' })
    expect(await chatModelName('org_1')).toBeNull()
  })

  it('is unknown, not an error, where the catalogue or the backend cannot be reached', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fetchModelCatalog.mockRejectedValue(new Error('catalogue down'))
    expect(await chatModelName('org_1')).toBeNull()
    fetchModelCatalog.mockResolvedValue(CATALOGUE)
    getWorkflowLlmBaseUrls.mockRejectedValue(new Error('backend down'))
    expect(await chatModelName('org_1')).toBeNull()
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})

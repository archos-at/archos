import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const mayManageModels = vi.hoisted(() => vi.fn())
const colleagues = vi.hoisted(() => vi.fn())
const session = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'u-1', featureFlags: [] as string[] }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND') } }))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (page: (of: typeof session) => unknown) => page(session) }))
vi.mock('@/lib/authz/organizations', () => ({ canManageModels: mayManageModels }))
vi.mock('@/lib/organizations/colleagues-to-ask', () => ({ colleaguesToAsk: colleagues }))
vi.mock('@/i18n/server', () => ({
  getLocale: async () => 'de',
  getTranslations: async () => (key: string, values?: { names?: string }) => [key, values?.names].filter(Boolean).join(' '),
}))
vi.mock('../model-config-card', () => ({ ModelConfigCard: () => <div data-testid="model-config" /> }))
vi.mock('../llm-credentials-card', () => ({ LlmCredentialsCard: () => <div data-testid="llm-credentials" /> }))

import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import OrganizationModelsPage from './page'

beforeEach(() => {
  mayManageModels.mockReset().mockReturnValue(true)
  colleagues.mockReset().mockResolvedValue([])
  session.featureFlags = []
  vi.stubEnv('REQUIRE_AUTH', 'true')
})
afterEach(() => vi.unstubAllEnvs())

describe('the office’s models', () => {
  test('are not there for an office with neither model settings nor its own keys', async () => {
    await expect(OrganizationModelsPage()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('show the one card the office has', async () => {
    session.featureFlags = [FEATURE_FLAGS.byokLlm]
    render(await OrganizationModelsPage())

    expect(screen.getByTestId('llm-credentials')).toBeInTheDocument()
    expect(screen.queryByTestId('model-config')).toBeNull()
  })

  test('tell whoever may not manage them why nothing is shown', async () => {
    session.featureFlags = [FEATURE_FLAGS.modelConfiguration, FEATURE_FLAGS.byokLlm]
    mayManageModels.mockReturnValue(false)
    render(await OrganizationModelsPage())

    expect(screen.getByText('notAdmin.title')).toBeInTheDocument()
    expect(screen.queryByTestId('model-config')).toBeNull()
    expect(screen.queryByTestId('llm-credentials')).toBeNull()
  })

  test('name the colleagues who can give access, when they can be read', async () => {
    session.featureFlags = [FEATURE_FLAGS.modelConfiguration]
    mayManageModels.mockReturnValue(false)
    colleagues.mockResolvedValue(['Anna Erste', 'Bert Zweiter'])
    const { unmount } = render(await OrganizationModelsPage())
    expect(screen.getByText('notAdmin.askNamed Anna Erste oder Bert Zweiter')).toBeInTheDocument()
    unmount()

    colleagues.mockResolvedValue([])
    render(await OrganizationModelsPage())
    expect(screen.getByText('notAdmin.description')).toBeInTheDocument()
  })
})

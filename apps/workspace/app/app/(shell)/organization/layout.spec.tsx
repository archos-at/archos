import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@/test-utils'

const session = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'u-1' }))
const enabled = vi.hoisted(() => vi.fn())
const mayManageModels = vi.hoisted(() => vi.fn())
const nav = vi.hoisted(() => vi.fn((_: { sections: string[] }) => null))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (page: (of: typeof session) => unknown) => page(session) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCadConnectorEnabled: () => false, isConnectorsEnabled: () => false, isModelSettingsEnabled: enabled }))
vi.mock('@/lib/authz/organizations', () => ({
  canManageMembers: () => false,
  canManageModels: mayManageModels,
  canViewAuditLogs: () => false,
  canViewDownloadLog: () => false,
  isOrgAdmin: () => false,
}))
vi.mock('@/i18n/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/components/shell', () => ({
  BackLink: () => null,
  ShellContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/features/organization/components/organization-nav', () => ({ OrganizationNav: nav }))

import OrganizationLayout from './layout'

async function sectionsShown(): Promise<string[]> {
  render(await OrganizationLayout({ children: null }))
  return nav.mock.lastCall?.[0].sections ?? []
}

beforeEach(() => {
  enabled.mockReset().mockReturnValue(true)
  mayManageModels.mockReset().mockReturnValue(true)
})

describe('the models entry of the organization menu', () => {
  test('is there for whoever manages the models of an office that has the settings', async () => {
    expect(await sectionsShown()).toContain('models')
    expect(enabled).toHaveBeenCalledWith(session)
  })

  test('is missing where the page behind it would show nothing', async () => {
    enabled.mockReturnValue(false)
    expect(await sectionsShown()).not.toContain('models')
  })

  test('is missing for whoever may not manage the models', async () => {
    mayManageModels.mockReturnValue(false)
    expect(await sectionsShown()).not.toContain('models')
  })
})

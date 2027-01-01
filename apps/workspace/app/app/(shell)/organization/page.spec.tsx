import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const reads = vi.hoisted(() => ({ overview: vi.fn(), settings: vi.fn(), instructions: vi.fn() }))
const session = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'u-1' }))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (page: (of: typeof session) => unknown) => page(session) }))
vi.mock('@/lib/authz/organizations', () => ({ canManageSkills: () => true, isOrgAdmin: () => true }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCadConnectorEnabled: () => false, isOfficeStandardsEnabled: () => false, isSkillsEnabled: () => false }))
vi.mock('@/lib/organizations/service', () => ({ getOrganizationOverview: reads.overview, getOrgSettings: reads.settings }))
vi.mock('@/lib/org-instructions/service', () => ({ getOrgInstructions: reads.instructions }))
vi.mock('@/lib/office-conventions/service', () => ({ listOfficeConventions: async () => [] }))
vi.mock('@/lib/skills/service', () => ({ listSkills: async () => [] }))
vi.mock('@/i18n/server', () => ({ getLocale: async () => 'de', getTranslations: async () => (key: string) => key }))
vi.mock('@/features/skills/components/skills-section', () => ({ SkillsSection: () => null }))
vi.mock('@/features/organization/components/office-conventions-card', () => ({ OfficeConventionsCard: () => null }))
vi.mock('@/features/organization/components/download-log-retention-form', () => ({ DownloadLogRetentionForm: () => null }))
vi.mock('./org-instructions-form', () => ({ OrgInstructionsForm: () => <div data-testid="instructions-form" /> }))
vi.mock('./org-settings-form', () => ({ OrgSettingsForm: () => <div data-testid="settings-form" /> }))
vi.mock('./home-country-notice', () => ({ HomeCountryNotice: () => null }))

import OrganizationOverviewPage from './page'

const OVERVIEW = { id: 'org-1', name: 'Büro Nord', domains: [], createdAt: '2026-01-01T00:00:00.000Z', memberCount: 4, memberCountCapped: false, pendingInviteCount: 0 }
const valueOf = (label: string): string | null | undefined => screen.getByText(label).closest('div')?.querySelector('dd')?.textContent

beforeEach(() => {
  reads.overview.mockReset().mockResolvedValue(OVERVIEW)
  reads.settings.mockReset().mockResolvedValue({ displayName: null, defaultLocale: null, homeCountry: null, settings: {} })
  reads.instructions.mockReset().mockResolvedValue({ instructions: '' })
})

describe('the office’s overview page', () => {
  test('states what it read, an office without a domain as such', async () => {
    render(await OrganizationOverviewPage())
    expect([valueOf('overview.members'), valueOf('overview.pendingInvites'), valueOf('overview.domains')]).toEqual(['4', '0', 'overview.noDomains'])
    expect(screen.getByTestId('settings-form')).toBeInTheDocument()
    expect(screen.getByTestId('instructions-form')).toBeInTheDocument()
  })

  test('leads from the members and the open invitations to where they are managed', async () => {
    render(await OrganizationOverviewPage())
    for (const [name, description] of [['4', 'overview.members'], ['0', 'overview.pendingInvites']] as const) {
      const link = screen.getByRole('link', { name })
      expect(link).toHaveAttribute('href', '/app/organization/access')
      expect(link).toHaveAccessibleDescription(description)
    }
  })

  test('puts a dash where a read failed, never a number or a „none“', async () => {
    reads.overview.mockResolvedValue({ ...OVERVIEW, memberCount: null, pendingInviteCount: null })
    const { unmount } = render(await OrganizationOverviewPage())
    expect([valueOf('overview.members'), valueOf('overview.pendingInvites')]).toEqual(['—', '—'])
    unmount()

    reads.overview.mockRejectedValue(new Error('down'))
    render(await OrganizationOverviewPage())
    expect([valueOf('overview.members'), valueOf('overview.pendingInvites'), valueOf('overview.domains')]).toEqual(['—', '—', '—'])
  })

  test('keeps the cards whose values could not be read, and says so in them', async () => {
    reads.settings.mockRejectedValue(new Error('down'))
    reads.instructions.mockRejectedValue(new Error('down'))
    render(await OrganizationOverviewPage())
    expect(screen.getByText('settings.loadError')).toBeInTheDocument()
    expect(screen.getByText('instructions.loadError')).toBeInTheDocument()
  })
})

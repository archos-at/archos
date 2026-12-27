import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const enabled = vi.hoisted(() => vi.fn())
const may = vi.hoisted(() => vi.fn())
const membersMayAdd = vi.hoisted(() => vi.fn())
const session = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'u-1' }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND') } }))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (page: (of: typeof session) => unknown) => page(session) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isConnectorsEnabled: enabled }))
vi.mock('@/lib/authz/permissions', () => ({ hasPermission: may, ORG_PERMISSIONS: { settingsManage: 'org:settings:manage' } }))
vi.mock('@/lib/organizations/member-connectors', () => ({ memberConnectorsAllowed: membersMayAdd }))
vi.mock('@/i18n/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/features/connectors', () => ({ OfficeConnectors: () => <div data-testid="office-connectors" /> }))

import OrganizationConnectorsPage from './page'

beforeEach(() => {
  enabled.mockReset().mockReturnValue(true)
  may.mockReset().mockReturnValue(true)
  membersMayAdd.mockReset().mockResolvedValue(true)
})

describe('the office’s connectors', () => {
  test('are not there for an office without connectors', async () => {
    enabled.mockReturnValue(false)
    await expect(OrganizationConnectorsPage()).rejects.toThrow('NEXT_NOT_FOUND')
    expect(enabled).toHaveBeenCalledWith(session)
  })

  test('stand beside the switch for the members’ own', async () => {
    membersMayAdd.mockResolvedValue(false)
    render(await OrganizationConnectorsPage())

    expect(screen.getByTestId('office-connectors')).toBeInTheDocument()
    expect(screen.getByRole('switch')).not.toBeChecked()
    expect(screen.getByRole('switch')).toBeEnabled()
    expect(membersMayAdd).toHaveBeenCalledWith('org-1')
  })

  test('leave the switch to those who manage the office', async () => {
    may.mockReturnValue(false)
    render(await OrganizationConnectorsPage())

    expect(screen.getByRole('switch')).toBeDisabled()
    expect(may).toHaveBeenCalledWith(session, 'org:settings:manage')
  })
})

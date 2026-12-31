import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const session = vi.hoisted(() => ({ role: 'member', permissions: [] as string[] }))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (page: (of: typeof session) => unknown) => page(session) }))
vi.mock('@/i18n/server', () => ({ getLocale: async () => 'de', getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/organizations/colleagues-to-ask', () => ({ colleaguesToAsk: async () => [] }))
vi.mock('../org-widgets', () => ({ OrgWidgets: () => null }))
vi.mock('../org-reingest-failed-card', () => ({ OrgReingestFailedCard: () => <div>reingest-card</div> }))

import OrganizationEnterprisePage from './page'

const USER_ADMIN = ['org:members:manage', 'widgets:users-table:manage']

beforeEach(() => {
  session.permissions = []
})

describe('the office’s sign-in and connections', () => {
  test.each([
    ['both', ['org:settings:manage', 'widgets:sso:manage'], 'subtitle', true],
    ['only the files', ['org:settings:manage'], 'subtitleWithoutConnections', true],
    ['only the connections', [...USER_ADMIN, 'widgets:sso:manage'], 'subtitleWithoutReingest', false],
    ['neither, as a user admin', USER_ADMIN, 'subtitleNothingToSet', false],
    ['neither, without administration', [], 'subtitleNothingToSet', false],
  ])('promise only what the account can do: %s', async (_case, permissions, subtitle, reingest) => {
    session.permissions = permissions
    render(await OrganizationEnterprisePage())

    expect(screen.getByText(`sections.enterprise.${subtitle}`)).toBeInTheDocument()
    expect(screen.queryByText('reingest-card') !== null).toBe(reingest)
  })
})

import { render, screen, within } from '@/test-utils'
import { describe, expect, test, vi } from 'vitest'

import { translatorFor } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import type { OrganizationMemberWithRole } from '@/lib/organizations/service'
import { PeopleDirectory } from './people-directory'

vi.mock('@workos-inc/widgets', () => ({
  WorkOsWidgets: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  UsersManagement: () => <div data-testid="users-management" />,
  internal_IntlContext: { Provider: ({ children }: { children: React.ReactNode }) => children },
}))

const t = translatorFor(organizationCopy, 'en')

const member = (over: Partial<OrganizationMemberWithRole> = {}): OrganizationMemberWithRole => ({
  id: 'user_1',
  email: 'anna.weber@buero.at',
  name: 'Anna Weber',
  roles: ['member'],
  status: 'active',
  ...over,
})

const rowFor = (email: string): HTMLElement =>
  within(screen.getByRole('table')).getByText(email).closest('tr') as HTMLElement

describe('PeopleDirectory', () => {
  test('falls back to the raw slug for a role the catalog does not know', () => {
    render(
      <PeopleDirectory
        members={[member({ roles: ['org-fire-marshal'] })]}
        showManagement={false}
      />
    )

    const row = rowFor('anna.weber@buero.at')
    expect(within(row).getByText('org-fire-marshal')).toBeInTheDocument()
  })

  test('names a known role in the office’s words, without its code', () => {
    render(<PeopleDirectory members={[member({ roles: ['admin'] })]} showManagement={false} />)

    const row = rowFor('anna.weber@buero.at')
    expect(within(row).getByText(t('invite.roles.admin'))).toBeInTheDocument()
    expect(within(row).queryByText('admin')).not.toBeInTheDocument()
  })

  test('a member WorkOS knows only by email still gets a row', () => {
    render(<PeopleDirectory members={[member({ name: null })]} showManagement={false} />)

    const row = rowFor('anna.weber@buero.at')
    expect(within(row).getByText('—')).toBeInTheDocument()
  })

  test('a failed roster load shows the error state instead of an empty table', () => {
    render(<PeopleDirectory members={[]} error showManagement={false} />)

    expect(screen.getByText(t('access.people.loadError'))).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText(t('access.people.empty'))).not.toBeInTheDocument()
  })

  test('an organization with no members reads as empty, not as broken', () => {
    render(<PeopleDirectory members={[]} showManagement={false} />)

    expect(screen.getByText(t('access.people.empty'))).toBeInTheDocument()
    expect(screen.queryByText(t('access.people.loadError'))).not.toBeInTheDocument()
  })
})

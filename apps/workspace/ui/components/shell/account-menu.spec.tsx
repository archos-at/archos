import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'

import { render, screen, within } from '@/test-utils'

const shown = vi.hoisted(() => ({ pathname: '/app/projects/p1/files', signOut: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => shown.pathname }))
vi.mock('@workos-inc/authkit-nextjs/components', () => ({ useAuth: () => ({ switchToOrganization: vi.fn() }) }))
vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: null, signOut: shown.signOut }) }))

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SHORTCUTS_PREFERENCE_KEY } from '@/hooks/use-shortcuts-preference'
import { I18nProvider } from '@/i18n'
import { AccountMenu, type AccountMenuProps } from './account-menu'

const ACCOUNT: AccountMenuProps = {
  name: 'Anna Berger',
  email: 'anna.berger@example.at',
  organizationName: 'Musterarchitektur ZT GmbH',
  introduces: false,
  insideProgram: false,
  authRequired: true,
  canManagePlatform: false,
  organizations: [],
  theme: 'system',
  onThemeChange: vi.fn(),
  onStartTour: vi.fn(),
  feedback: { updatedCount: 0, onOpen: vi.fn() },
}

const menuOf = (props: Partial<AccountMenuProps>): ReactElement => (
  <I18nProvider initialLocale="de">
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger>account</DropdownMenuTrigger>
      <DropdownMenuContent>
        <AccountMenu {...ACCOUNT} {...props} />
      </DropdownMenuContent>
    </DropdownMenu>
  </I18nProvider>
)

beforeEach(() => {
  shown.pathname = '/app/projects/p1/files'
})
afterEach(() => localStorage.clear())

describe('the account menu', () => {
  test('changes the design in one press and stays open', async () => {
    const onThemeChange = vi.fn()
    render(menuOf({ onThemeChange }))
    const design = screen.getByRole('group', { name: 'Design' })
    expect(within(design).getByRole('menuitemradio', { name: 'System' })).toBeChecked()

    await userEvent.click(within(design).getByRole('menuitemradio', { name: 'Dunkel' }))

    expect(onThemeChange).toHaveBeenCalledWith('dark')
    expect(design).toBeInTheDocument()
  })

  test('changes the language in one press and stays open in it', async () => {
    render(menuOf({}))
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'English' }))
    expect(within(screen.getByRole('group', { name: 'Language' })).getByRole('menuitemradio', { name: 'English' })).toBeChecked()
  })

  test('marks the page the person is on, and the pages under it', () => {
    shown.pathname = '/app/organization/models'
    render(menuOf({}))
    expect(screen.getAllByRole('menuitem').filter((row) => row.getAttribute('aria-current') === 'page')).toEqual([
      screen.getByRole('menuitem', { name: /^Organisation/ }),
    ])
  })

  test('shows the keys that lead to a page, unless the person turned the keys off', () => {
    const { unmount } = render(menuOf({}))
    expect(screen.getByRole('menuitem', { name: /^Organisation/ })).toHaveTextContent('G O')
    unmount()

    localStorage.setItem(SHORTCUTS_PREFERENCE_KEY, 'false')
    render(menuOf({}))
    expect(screen.getByRole('menuitem', { name: /^Organisation/ })).not.toHaveTextContent('G O')
  })

  test('names the office only where the button that opened it could not', () => {
    const { unmount } = render(menuOf({ introduces: false }))
    expect(screen.queryByText('Musterarchitektur ZT GmbH')).not.toBeInTheDocument()
    unmount()

    render(menuOf({ introduces: true }))
    expect(screen.getByText('Musterarchitektur ZT GmbH')).toBeInTheDocument()
  })

  test('says once who is signed in when the address is all there is', () => {
    render(menuOf({ name: 'anna.berger@example.at', introduces: true }))
    expect(screen.getAllByText('anna.berger@example.at')).toHaveLength(1)
  })

  test('offers the platform to its operator alone, and signing out to who signed in', () => {
    const { unmount } = render(menuOf({ canManagePlatform: true }))
    expect(screen.getByRole('menuitem', { name: 'Plattform' })).toHaveAttribute('href', '/app/platform')
    expect(screen.getByRole('menuitem', { name: 'Abmelden' })).toBeInTheDocument()
    unmount()

    render(menuOf({ authRequired: false }))
    expect(screen.queryByRole('menuitem', { name: 'Plattform' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Abmelden' })).not.toBeInTheDocument()
  })

  test('counts the feedback that has news, and leaves the row out where there is none to open', () => {
    const { unmount } = render(menuOf({ feedback: { updatedCount: 2, onOpen: vi.fn() } }))
    expect(within(screen.getByTestId('user-menu-feedback-threads')).getByLabelText('2 neu')).toHaveTextContent('2')
    unmount()

    render(menuOf({ feedback: null }))
    expect(screen.queryByTestId('user-menu-feedback-threads')).not.toBeInTheDocument()
  })
})

describe('the news in the account menu', () => {
  test('always has its place, and says so when a week is unread', () => {
    const { unmount } = render(menuOf({ unseenNews: false }))
    expect(screen.getByRole('menuitem', { name: 'Neuerungen' })).toHaveAttribute('href', '/app/whats-new')
    unmount()
    render(menuOf({ unseenNews: true }))
    expect(screen.getByRole('menuitem', { name: 'Neuerungen Neu' })).toHaveAttribute('href', '/app/whats-new')
  })
})

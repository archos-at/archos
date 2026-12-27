import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { PRODUCT_NAME } from '@/lib/brand'
import { HELP_PATH } from '@/lib/features/help-paths'
import userEvent from '@testing-library/user-event'

vi.mock('@workos-inc/authkit-nextjs/components', () => ({ useAuth: () => ({ switchToOrganization: vi.fn() }) }))
vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: null, signOut: vi.fn() }) }))
vi.mock('@/features/onboarding/components/product-tour', () => ({ useStartProductTour: () => vi.fn() }))
vi.mock('@/features/product-feedback/components', () => ({
  useFeedbackAvailable: () => false,
  useFeedbackUpdatedCount: () => 0,
  useOpenFeedbackThreads: () => vi.fn(),
}))

import { CadWayIn } from './cad-way-in'
import { SidebarUserMenu } from './sidebar-user-menu'

async function openMenu(organizations: { id: string; name: string; current: boolean }[]) {
  render(<SidebarUserMenu authRequired user={{ name: 'Anna Berger' }} organizations={organizations} />)
  await userEvent.click(screen.getByRole('button'))
  await screen.findByRole('menu')
}

describe('SidebarUserMenu', () => {
  test.each([[true], [false]])('leads to the page about the CAD program where the office has it: %s', async (available) => {
    render(<CadWayIn open={available}><SidebarUserMenu authRequired user={{ name: 'Anna Berger' }} /></CadWayIn>)
    await userEvent.click(screen.getByRole('button'))
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitem', { name: `${PRODUCT_NAME} in Archicad` })?.getAttribute('href') ?? null).toBe(available ? '/app/cad' : null)
  })

  test('leads to what a person can look up there when the CAD program itself shows the page, called by the name that place goes by', async () => {
    vi.stubGlobal('CadHost', {})
    render(<CadWayIn open><SidebarUserMenu authRequired user={{ name: 'Anna Berger' }} /></CadWayIn>)
    await userEvent.click(screen.getByRole('button'))
    expect(await screen.findByRole('menuitem', { name: 'Archicad on your computers' })).toHaveAttribute('href', '/app/profile#cad-connection')
    expect(screen.getByRole('menuitem', { name: `About ${PRODUCT_NAME} in Archicad` })).toHaveAttribute('href', '/app/profile#cad-installation')
    expect(screen.queryByRole('menuitem', { name: `${PRODUCT_NAME} in Archicad` })).toBeNull()
    vi.unstubAllGlobals()
  })

  test('offers the switch to someone in several organizations', async () => {
    await openMenu([
      { id: 'org_1', name: 'Test Office', current: true },
      { id: 'org_2', name: 'feld72 Architekten', current: false },
    ])

    expect(screen.getByTestId('user-menu-switch-organization')).toBeInTheDocument()
  })

  test('offers nothing to someone in one organization', async () => {
    await openMenu([])

    expect(screen.queryByTestId('user-menu-switch-organization')).not.toBeInTheDocument()
  })
})

describe('the account menu inside the CAD program', () => {
  test('holds the connection, the look, the language, the help and the way out, and another office for who has one', async () => {
    vi.stubGlobal('CadHost', {})
    render(
      <CadWayIn open>
        <SidebarUserMenu
          authRequired
          canManagePlatform
          user={{ name: 'Anna Berger' }}
          organizations={[
            { id: 'org_1', name: 'Test Office', current: true },
            { id: 'org_2', name: 'Other Office', current: false },
          ]}
        />
      </CadWayIn>,
    )
    await userEvent.click(screen.getByRole('button'))
    await screen.findByRole('menu')
    const hrefs = screen.getAllByRole('menuitem').flatMap((item) => item.getAttribute('href') ?? [])
    expect(hrefs).toEqual(['/app/profile#cad-connection', '/app/profile#cad-installation', HELP_PATH])
    expect(screen.getByTestId('user-menu-switch-organization')).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Product tour' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})

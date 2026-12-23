import { describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@/test-utils'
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

async function openMenu(organizations: { id: string; name: string; current: boolean }[], showConnectors?: boolean) {
  render(<SidebarUserMenu authRequired user={{ name: 'Anna Berger' }} organizations={organizations} showConnectors={showConnectors} />)
  await userEvent.click(screen.getByRole('button'))
  await screen.findByRole('menu')
}

describe('SidebarUserMenu', () => {
  test.each([[true], [false]])('leads to the page about the CAD program where the office has it: %s', async (available) => {
    render(<CadWayIn open={available}><SidebarUserMenu authRequired user={{ name: 'Anna Berger' }} /></CadWayIn>)
    await userEvent.click(screen.getByRole('button'))
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitem', { name: /in Archicad$/ })?.getAttribute('href') ?? null).toBe(available ? '/app/cad' : null)
  })

  test('leads to what a person can look up there when the CAD program itself shows the page', async () => {
    vi.stubGlobal('CadHost', {})
    render(<CadWayIn open><SidebarUserMenu authRequired user={{ name: 'Anna Berger' }} /></CadWayIn>)
    await userEvent.click(screen.getByRole('button'))
    expect(await screen.findByRole('menuitem', { name: /in Archicad$/ })).toHaveAttribute('href', '/app/profile#cad-connection')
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

  test('leads to the connectors only where they are switched on', async () => {
    await openMenu([], true)
    expect(screen.getByTestId('user-menu-connectors')).toHaveAttribute('href', '/app/connectors')
    cleanup()

    await openMenu([])
    expect(screen.queryByTestId('user-menu-connectors')).not.toBeInTheDocument()
  })
})

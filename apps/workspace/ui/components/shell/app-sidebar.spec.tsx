import { forwardRef, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { SIDEBAR_PEEK_CLOSE_MS } from '@/components/ui/sidebar-peek'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, afterEach } from 'vitest'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useShellOverlays } from './shell-overlays'
import { PhoneProjectProvider } from './phone-floating-bar'
import { AppSidebar } from './app-sidebar'
import { useRailSide } from './rail-side'
import { useProjectOverview } from './project-overview-entry'
import { RECENT_PROJECTS_STORAGE_KEY, recordRecentProject } from './recent-projects'
import { RECENT_CHATS_COLLAPSED_STORAGE_KEY, RailChatsSource, type RailChats } from './rail-chats'

let pathname = '/app/projects/p1/chat'
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}))

vi.mock('next/link', () => ({
  default: forwardRef<
    HTMLAnchorElement,
    { href: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>
  >(function MockLink({ href, children, ...rest }, ref) {
    return (
      <a ref={ref} href={href} {...rest}>
        {children}
      </a>
    )
  }),
}))


vi.mock('./project-switcher', async () => {
  const { useState } = await import('react')
  return {
    ProjectSwitcher: () => {
      const [open, setOpen] = useState(false)
      return <button type="button" data-testid="selector" data-state={open ? 'open' : 'closed'} onClick={() => setOpen(!open)} />
    },
  }
})
vi.mock('./connection-band', () => ({
  ConnectionBand: ({ appearance = 'band' }: { appearance?: string }) => (
    <div data-testid="connection-band" data-appearance={appearance} />
  ),
}))
vi.mock('./sidebar-user-menu', () => ({
  SidebarUserMenu: () => <div data-testid="user-menu" />,
}))
vi.mock('@/components/brand/logo', () => ({ Logo: () => <div /> }))

vi.mock('@/hooks/use-is-mobile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-is-mobile')>()),
  useIsMobile: vi.fn(() => false),
}))

const baseProps = {
  projectId: 'p1',
  projects: [{ id: 'p1', name: 'Project One' }],
  authRequired: false,
  canAccessInbox: true,
}

afterEach(() => {
  pathname = '/app/projects/p1/chat'
  window.localStorage.removeItem('sidebar.collapsed')
  vi.mocked(useIsMobile).mockReturnValue(false)
  useShellOverlays.setState({ paletteOpen: false, menuOpen: false })
  act(() => {
    useRailSide.getState().settle()
    useProjectOverview.getState().setOpen(false)
  })
})

describe('the inbox is a row of the rail, for a reader who may reach it', () => {
  test('is absent when the reader cannot reach the inbox', () => {
    render(<AppSidebar {...baseProps} canAccessInbox={false} />)
    expect(screen.queryByText('Inbox')).not.toBeInTheDocument()
  })

  test('opens a glance beside the row, and on the phone the page itself', async () => {
    const { unmount } = render(<AppSidebar {...baseProps} />)
    expect(screen.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('link', { name: 'Inbox' })).toHaveAttribute('href', '/app/inbox')
    unmount()

    vi.mocked(useIsMobile).mockReturnValue(true)
    render(<AppSidebar {...baseProps} />)
    await userEvent.setup().click(screen.getByTestId('phone-menu-button'))
    const drawer = await screen.findByRole('dialog', { name: 'Menu' })
    expect(within(drawer).getByRole('link', { name: 'Inbox' })).not.toHaveAttribute('aria-expanded')
  })
})

describe('one row is lit: the place the person is at', () => {
  test.each([
    ['/app/projects/p1/files', 'Documents'],
    ['/app/projects/p1/setup', 'Project settings'],
    ['/app/inbox', 'Inbox'],
    ['/app/office-shelf', 'Office library'],
  ])('at %s it is %s', (at, name) => {
    pathname = at
    const { container } = render(<AppSidebar {...baseProps} canAccessOfficeShelf />)
    const pills = Array.from(container.querySelectorAll('[data-slot="rail-active-pill"]'))
    expect(pills.map((pill) => pill.closest('a'))).toEqual([screen.getByRole('link', { name })])
  })

  test('a press lights its row before the page has come', () => {
    pathname = '/app/projects/p1/files'
    const { container } = render(<AppSidebar {...baseProps} canAccessOfficeShelf />)
    act(() => useRailSide.getState().begin({ mode: 'project', projectId: 'p1', path: '/app/office-shelf' }))
    const pills = Array.from(container.querySelectorAll('[data-slot="rail-active-pill"]'))
    expect(pills.map((pill) => pill.closest('a'))).toEqual([screen.getByRole('link', { name: 'Office library' })])
  })
})

describe('AppSidebar - click-dummy IA (FB-9/FB-10)', () => {
  test('Chat links to a FRESH chat (?new=1), not the last thread', () => {
    render(<AppSidebar {...baseProps} />)
    const links = screen
      .getAllByText('New chat')
      .map((el) => el.closest('a'))
      .filter((link): link is HTMLAnchorElement => link !== null)
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/app/projects/p1/chat?new=1')
    }
  })
})

describe('AppSidebar - Automation nav item', () => {
  test('hides the Automation nav item by default (feature-flagged, default off)', () => {
    render(<AppSidebar {...baseProps} />)
    expect(screen.queryByText('Automation')).not.toBeInTheDocument()
    expect(screen.getAllByText('New chat').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Documents').length).toBeGreaterThan(0)
  })
})

describe('AppSidebar - office shelf nav item (ADR-0024)', () => {
  test('hides office shelf by default (org feature flag off)', () => {
    render(<AppSidebar {...baseProps} />)
    expect(screen.queryByText('Office library')).not.toBeInTheDocument()
  })

  test('keeps Office library lit on its standards tab, which has no doorway of its own', () => {
    pathname = '/app/base-knowledge'
    render(<AppSidebar {...baseProps} canAccessOfficeShelf canAccessOfficeStandards />)
    expect(screen.queryByText('Office standards')).not.toBeInTheDocument()
    const shelf = screen.getAllByRole('link', { name: /Office library/ })[0]
    expect(shelf).toHaveAttribute('data-active', 'true')
  })

  test('lists no office standards without the office-standards entitlement, the Archiv still there', () => {
    render(<AppSidebar {...baseProps} canAccessOfficeShelf />)
    expect(screen.queryByText('Office standards')).not.toBeInTheDocument()
    expect(screen.getAllByText('Office library').length).toBeGreaterThan(0)
  })
})

describe('AppSidebar - collapsed icon rail', () => {
  test('keeps nav labels in the a11y tree but does not paint them', async () => {
    const user = userEvent.setup()
    render(<AppSidebar {...baseProps} canAccessOfficeShelf />)

    const sections = screen.getByLabelText('Project sections')
    const org = screen.getByRole('navigation', { name: 'Organization' })
    expect(within(sections).getByText('New chat')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }))

    await waitFor(() => expect(within(sections).getByText('New chat')).toHaveClass('sr-only'))
    expect(within(sections).getByText('Documents')).toHaveClass('sr-only')
    expect(within(org).getByText('Office library')).toHaveClass('sr-only')
  })
})

describe('AppSidebar - the folded rail opens over the page under the pointer', () => {
  const rail = (): HTMLElement => document.querySelector('[data-slot="sidebar-container"]')!
  const group = (): HTMLElement => document.querySelector('[data-slot="sidebar"]')!
  const fold = async (): Promise<void> => {
    render(<AppSidebar {...baseProps} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Collapse sidebar' }))
  }
  const enter = (pointerType = 'mouse'): void => {
    fireEvent.pointerEnter(rail(), { pointerType })
  }

  test('labels come back while the page keeps the strip’s width, and the control now keeps the rail open', async () => {
    await fold()
    await waitFor(() => expect(group()).toHaveAttribute('data-collapsible', 'icon'))
    enter()
    await waitFor(() => expect(group()).toHaveAttribute('data-peek', 'true'))
    expect(group()).toHaveAttribute('data-gap', 'icon')
    expect(group()).toHaveAttribute('data-collapsible', '')
    expect(within(screen.getByLabelText('Project sections')).getByText('Documents')).not.toHaveClass('sr-only')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Keep the sidebar open' }))
    expect(group()).toHaveAttribute('data-state', 'expanded')
    expect(group()).not.toHaveAttribute('data-peek')
  })

  test('stays open while a menu opened from it is open', async () => {
    await fold()
    enter()
    await waitFor(() => expect(group()).toHaveAttribute('data-peek', 'true'))
    await userEvent.setup().click(screen.getByTestId('selector'))
    expect(screen.getByTestId('selector')).toHaveAttribute('data-state', 'open')
    screen.getByTestId('selector').blur()
    fireEvent.pointerMove(document.body)
    await new Promise((resolve) => setTimeout(resolve, SIDEBAR_PEEK_CLOSE_MS + 80))
    expect(group()).toHaveAttribute('data-peek', 'true')

    await userEvent.setup().click(screen.getByTestId('selector'))
    screen.getByTestId('selector').blur()
    fireEvent.pointerMove(document.body)
    await waitFor(() => expect(group()).not.toHaveAttribute('data-peek'))
  })
})

describe('AppSidebar - the phone’s floating buttons', () => {
  const bar = (): HTMLElement => document.querySelector<HTMLElement>('[data-slot="phone-floating-bar"]')!

  test('over a page: the menu, the place it is in and the search; no way back where the page has its own', () => {
    pathname = '/app/projects/p1/files'
    render(
      <PhoneProjectProvider value="Project One">
        <AppSidebar {...baseProps} />
      </PhoneProjectProvider>
    )
    expect(within(bar()).getByTestId('phone-menu-button')).toHaveAttribute('aria-haspopup', 'dialog')
    expect(within(bar()).getByTestId('phone-place')).toHaveTextContent('DocumentsProject One')
    expect(within(bar()).getByTestId('phone-place').outerHTML).not.toContain('arrives')
    expect(within(bar()).getByRole('button', { name: 'Documents Project One, open menu' })).toBeInTheDocument()
    expect(within(bar()).getByTestId('shell-search')).toBeInTheDocument()
    expect(within(bar()).queryByTestId('phone-back')).toBeNull()
  })

  test('over a chat: the menu and a new chat, the chat’s header names the rest', () => {
    for (const [path, projectId, fresh] of [
      ['/app/projects/p1/chat', 'p1', '/app/projects/p1/chat?new=1'],
      ['/app/personal/chat', null, '/app/personal/chat?new=1'],
    ] as const) {
      pathname = path
      const { unmount } = render(<AppSidebar {...baseProps} projectId={projectId} />)
      expect(within(bar()).getByTestId('phone-new-chat')).toHaveAttribute('href', fresh)
      expect(within(bar()).queryByTestId('phone-place')).toBeNull()
      unmount()
    }
  })

  test('a bare flow has no page header, so the way back takes the menu’s place in the bar', async () => {
    pathname = '/app/projects/p1/setup'
    const user = userEvent.setup()
    render(<AppSidebar {...baseProps} />)
    expect(within(bar()).getByRole('link', { name: 'Back to Project settings' })).toHaveAttribute('href', '/app/projects/p1/settings')
    expect(within(bar()).queryByTestId('phone-menu-button')).toBeNull()
    await user.click(within(bar()).getByTestId('shell-search'))
    expect(useShellOverlays.getState().paletteOpen).toBe(true)
  })

  test('a page opened from anywhere has its own name and the way back in the bar, and its name opens the menu', async () => {
    pathname = '/app/organization/budgets'
    render(<AppSidebar {...baseProps} />)
    expect(within(bar()).getByTestId('phone-place')).toHaveTextContent(/^Organization$/)
    expect(within(bar()).getByTestId('phone-back')).toHaveAttribute('href', '/app')
    expect(within(bar()).queryByTestId('phone-menu-button')).toBeNull()
    await userEvent.setup().click(within(bar()).getByTestId('phone-place'))
    expect(useShellOverlays.getState().menuOpen).toBe(true)
  })

  test('a link followed in the drawer closes it', async () => {
    pathname = '/app/projects/p1/files'
    vi.mocked(useIsMobile).mockReturnValue(true)
    const user = userEvent.setup()
    render(<AppSidebar {...baseProps} />)
    await user.click(within(bar()).getByTestId('phone-menu-button'))
    const drawer = await screen.findByRole('dialog', { name: 'Menu' })
    await user.click(within(drawer).getByRole('link', { name: 'New chat' }))
    expect(useShellOverlays.getState().menuOpen).toBe(false)
  })

  test.each([
    ['the switch, with no project opened yet', (drawer: HTMLElement) => within(drawer).getByTestId('rail-mode-project')],
    ['the brand', (drawer: HTMLElement) => within(drawer).getByRole('link', { name: /all projects/ })],
  ])('the project overview opened from %s comes up over the drawer, which stays', async (_from, way) => {
    pathname = '/app/personal/chat'
    window.localStorage.removeItem(RECENT_PROJECTS_STORAGE_KEY)
    vi.mocked(useIsMobile).mockReturnValue(true)
    const user = userEvent.setup()
    render(<AppSidebar {...baseProps} projectId={null} />)
    await user.click(within(bar()).getByTestId('phone-menu-button'))
    await user.click(way(await screen.findByRole('dialog', { name: 'Menu' })))
    expect(useProjectOverview.getState().open).toBe(true)
    expect(useShellOverlays.getState().menuOpen).toBe(true)
  })

  test('the search comes up over the drawer, which stays', async () => {
    pathname = '/app/personal/chat'
    vi.mocked(useIsMobile).mockReturnValue(true)
    const user = userEvent.setup()
    render(<AppSidebar {...baseProps} projectId={null} />)
    await user.click(within(bar()).getByTestId('phone-menu-button'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Menu' })).getByTestId('shell-search'))
    expect(useShellOverlays.getState().paletteOpen).toBe(true)
    expect(useShellOverlays.getState().menuOpen).toBe(true)
  })

  test('the switch to the other side keeps the drawer open, through the page that follows; a chat then closes it', async () => {
    pathname = '/app/personal/chat'
    recordRecentProject('p1')
    vi.mocked(useIsMobile).mockReturnValue(true)
    const user = userEvent.setup()
    const { rerender } = render(<AppSidebar {...baseProps} projectId={null} navigateSide={() => {}} />)
    await user.click(within(bar()).getByTestId('phone-menu-button'))
    const drawer = await screen.findByRole('dialog', { name: 'Menu' })

    await user.click(within(drawer).getByTestId('rail-mode-project'))
    expect(useShellOverlays.getState().menuOpen).toBe(true)
    const project = drawer.querySelector<HTMLElement>('[data-slot="rail-side"][data-side="project"]')!
    expect(within(project).getByRole('link', { name: 'New chat' })).toHaveAttribute('aria-current', 'page')

    pathname = '/app/projects/p1/chat'
    rerender(<AppSidebar {...baseProps} projectId="p1" navigateSide={() => {}} />)
    expect(useShellOverlays.getState().menuOpen).toBe(true)

    act(() => useRailSide.getState().settle())
    await user.click(within(project).getByRole('link', { name: 'New chat' }))
    expect(useShellOverlays.getState().menuOpen).toBe(false)
  })

  test('a page that changes under the drawer for any other reason closes it', async () => {
    pathname = '/app/projects/p1/files'
    vi.mocked(useIsMobile).mockReturnValue(true)
    const { rerender } = render(<AppSidebar {...baseProps} />)
    await userEvent.setup().click(within(bar()).getByTestId('phone-menu-button'))
    pathname = '/app/projects/p1/settings'
    rerender(<AppSidebar {...baseProps} />)
    expect(useShellOverlays.getState().menuOpen).toBe(false)
  })

  test('shows the connection on a phone, where the rail footer is out of sight', () => {
    pathname = '/app/projects/p1/files'
    vi.mocked(useIsMobile).mockReturnValue(true)
    render(<AppSidebar {...baseProps} />)
    expect(within(bar()).getByTestId('connection-band')).toBeInTheDocument()
    expect(screen.getAllByTestId('connection-band')).toHaveLength(1)
  })
})

describe('AppSidebar - active state', () => {
  test('marks the Chat item as the current page on the chat route', () => {
    render(<AppSidebar {...baseProps} />)
    const chatLinks = screen.getAllByText('New chat').map((el) => el.closest('a'))
    expect(chatLinks.some((link) => link?.getAttribute('aria-current') === 'page')).toBe(true)
    const filesLinks = screen.getAllByText('Documents').map((el) => el.closest('a'))
    for (const link of filesLinks) {
      expect(link).not.toHaveAttribute('aria-current')
    }
  })
})

describe('AppSidebar - the org doorways stay reachable from inside a project', () => {
  test('marks the office library doorway current while its page stands beside the project’s rail', () => {
    pathname = '/app/office-shelf'
    render(<AppSidebar {...baseProps} canAccessOfficeShelf />)
    const officeShelf = screen
      .getAllByText('Office library')
      .map((el) => el.closest('a'))
      .filter((link): link is HTMLAnchorElement => link !== null)
    expect(officeShelf.some((link) => link.getAttribute('aria-current') === 'page')).toBe(true)
    expect(screen.getAllByText('Documents').length).toBeGreaterThan(0)
  })
})

describe('AppSidebar - the project’s last chats under the sections', () => {
  const chats = (over: Partial<RailChats> = {}): RailChats => ({
    items: [
      { id: 'c1', title: 'Rettungswege Bürogebäude GK4 Wien', href: '/app/projects/p1/chat?session=c1', current: false },
      { id: 'c2', title: 'Fluchtweglänge im Erdgeschoss', href: '/app/projects/p1/chat?session=c2', current: true },
    ],
    allHref: '/app/projects/p1/chat',
    onOpen: vi.fn(),
    onOpenAll: vi.fn(),
    ...over,
  })
  const renderWith = (value: RailChats | null, props: Partial<typeof baseProps> & { pathname?: string } = {}) =>
    render(
      <RailChatsSource value={value}>
        <AppSidebar {...baseProps} {...props} />
      </RailChatsSource>
    )

  test('the heading folds the list away and back, and the browser remembers it', async () => {
    window.localStorage.removeItem(RECENT_CHATS_COLLAPSED_STORAGE_KEY)
    const user = userEvent.setup()
    const { unmount } = renderWith(chats())
    const toggle = screen.getByRole('button', { name: 'Recent chats' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Fluchtweglänge im Erdgeschoss' })).toBeNull()
    expect(window.localStorage.getItem(RECENT_CHATS_COLLAPSED_STORAGE_KEY)).toBe('1')
    unmount()
    renderWith(chats())
    expect(await screen.findByRole('button', { name: 'Recent chats', expanded: false })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Recent chats' }))
    expect(screen.getByRole('link', { name: 'Fluchtweglänge im Erdgeschoss' })).toBeInTheDocument()
    window.localStorage.removeItem(RECENT_CHATS_COLLAPSED_STORAGE_KEY)
  })

  test('the open chat is the current place: the one sheet, and „New chat“ no more than ink', () => {
    const { container } = renderWith(chats())
    const open = screen.getByRole('link', { name: 'Fluchtweglänge im Erdgeschoss' })
    expect(open).toHaveAttribute('aria-current', 'page')
    const pills = Array.from(container.querySelectorAll('[data-slot="rail-active-pill"]'))
    expect(pills).toHaveLength(1)
    expect(pills[0]!.closest('a')).toBe(open)
    const chat = within(screen.getByLabelText('Project sections')).getByText('New chat').closest('a')
    expect(chat).not.toHaveAttribute('aria-current')
    expect(chat).toHaveClass('text-foreground')
  })

  test('one dot, one meaning: it stands on the chats that need the person, a new answer is a name in ink, and each row says its state', () => {
    const base = chats().items[0]!
    const row = (name: string) => screen.getByRole('link', { name })
    const hasDot = (name: string) => row(name).querySelector('[data-slot="your-turn-dot"]') !== null
    const hasRing = (name: string) => row(name).querySelector('[data-slot="chat-working-ring"]') !== null
    renderWith(
      chats({
        items: [
          { ...base, id: 'w', title: 'Fluchtwege', activity: 'working' },
          { ...base, id: 'q', title: 'Stellplätze', activity: 'waiting' },
          { ...base, id: 'a', title: 'Abstandsflächen', activity: 'answered' },
          { ...base, id: 'f', title: 'Barrierefreiheit', activity: 'failed' },
          { ...base, id: 'n', title: 'Brandschutz', activity: null },
        ],
      })
    )
    const rows = ['Fluchtwege (working)', 'Stellplätze (waiting for your answer)', 'Abstandsflächen (answer ready)', 'Barrierefreiheit (answer failed)', 'Brandschutz']
    expect(rows.map(hasDot)).toEqual([false, true, false, true, false])
    expect(rows.map(hasRing)).toEqual([true, false, false, false, false])
    expect(within(row(rows[2]!)).getByText('Abstandsflächen')).toHaveClass('text-foreground', 'font-medium')
    expect(within(row(rows[4]!)).getByText('Brandschutz')).not.toHaveClass('text-foreground')
  })

  test('a chat on its way takes the sheet from the page it was pressed on', () => {
    renderWith(chats({ openingPath: '/app/projects/p1/chat', chatOpen: true }), { pathname: '/app/projects/p1/files' })
    expect(screen.getByRole('link', { name: 'Fluchtweglänge im Erdgeschoss' })).toHaveAttribute('aria-current', 'page')
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
  })

  test('with no chat open, „Chat“ stays the current place', () => {
    renderWith(chats({ items: chats().items.map((item) => ({ ...item, current: false })) }))
    const chat = within(screen.getByLabelText('Project sections')).getByText('New chat').closest('a')
    expect(chat).toHaveAttribute('aria-current', 'page')
  })

  test('marks nothing in the strip for an open chat that is older than the listed ones', async () => {
    pathname = '/app/projects/p1/chat'
    renderWith(chats({ items: chats().items.map((chat) => ({ ...chat, current: false })), chatOpen: true }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(document.querySelector('[data-sidebar="sidebar"] [aria-current="page"]')).toBeNull()
  })
})

describe('folding the rail by keyboard', () => {
  test('keeps the focus on the control that folds and unfolds it', async () => {
    const user = userEvent.setup()
    render(<AppSidebar {...baseProps} />)
    screen.getByRole('button', { name: 'Collapse sidebar' }).focus()

    await user.keyboard('{Enter}')

    const fold = document.querySelector<HTMLElement>('[data-slot="rail-fold"]')
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(fold).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveFocus()
  })
})

describe('inside the CAD program the rail holds the chats and the way to another project', () => {
  const everything = { canAccessOfficeShelf: true, canAccessOfficeStandards: true, showAutomation: true, inboundMailEnabled: true, phoneMenuMark: <i data-testid="menu-mark" /> }
  const places = (): (string | null)[] => screen.getAllByRole('link').map((link) => link.getAttribute('href'))
  afterEach(() => vi.unstubAllGlobals())

  test('leads to the files, the automation, the settings and the office only outside of it', () => {
    const elsewhere = ['/app/projects/p1/files', '/app/projects/p1/automation', '/app/projects/p1/settings', '/app/inbox', '/app/office-shelf']
    const { unmount } = render(<AppSidebar {...baseProps} {...everything} />)
    expect(places()).toEqual(expect.arrayContaining(elsewhere))
    expect(screen.getByTestId('rail-mode-personal')).toBeInTheDocument()
    unmount()

    vi.stubGlobal('CadHost', {})
    render(<AppSidebar {...baseProps} {...everything} />)
    expect(places()).toContain('/app/projects/p1/chat?new=1')
    for (const place of elsewhere) expect(places()).not.toContain(place)
    expect(screen.queryByTestId('rail-mode-personal')).toBeNull()
    expect(screen.getByTestId('selector')).toBeInTheDocument()
    expect(screen.queryByTestId('menu-mark')).toBeNull()
  })

  test('keeps the switch on the personal side, where nothing else leads back to a project', () => {
    vi.stubGlobal('CadHost', {})
    pathname = '/app/personal/chat'
    render(<AppSidebar {...baseProps} {...everything} projectId={null} />)
    expect(screen.getByTestId('rail-mode-project')).toBeInTheDocument()
    expect(places()).not.toContain('/app/personal-shelf')
  })
})

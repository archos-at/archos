// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { createElement, forwardRef, type AnchorHTMLAttributes, type ReactNode, type ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { productionSources } from '@/test-utils/source-ast'
import { AppSidebar } from './app-sidebar'
import { ProjectSectionFrame } from './project-section-frame'
import { RailChatsSource, type RailChats } from './rail-chats'
import { phoneBackTarget } from './phone-back'
import { useShellOverlays } from './shell-overlays'
import { PhoneProjectProvider } from './phone-floating-bar'

const shell = vi.hoisted(() => ({ pathname: '/app/projects/p1/chat', phone: false }))

vi.mock('next/navigation', () => ({
  usePathname: () => shell.pathname,
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}))

vi.mock('next/link', () => ({
  default: forwardRef<HTMLAnchorElement, { href: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>>(
    function MockLink({ href, children, ...rest }, ref) {
      return createElement('a', { ref, href, ...rest }, children)
    }
  ),
}))

vi.mock('@/hooks/use-last-project-section', () => ({
  useRecordProjectSection: () => {},
  pruneProjectSections: () => {},
}))

vi.mock('./connection-band', () => ({
  ConnectionBand: ({ appearance = 'band' }: { appearance?: string }) =>
    createElement('div', { 'data-testid': 'connection-band', 'data-appearance': appearance }),
}))
vi.mock('./sidebar-user-menu', () => ({ SidebarUserMenu: () => createElement('div') }))
vi.mock('@/components/brand/logo', () => ({ Logo: () => createElement('div') }))
vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: null, signOut: vi.fn() }) }))
vi.mock('@/hooks/use-is-mobile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-is-mobile')>()),
  useIsMobile: () => shell.phone,
}))

const PROJECT = { id: 'p1', name: 'Project One' }
const PROJECTS = [PROJECT, { id: 'p2', name: 'Project Two' }]
const BASE_PROPS = { projectId: 'p1', projects: PROJECTS, authRequired: false, canAccessInbox: true }

function renderRail(props: Partial<typeof BASE_PROPS> = {}, chats: RailChats | null = null) {
  return render(
    createElement(RailChatsSource, { value: chats }, createElement(AppSidebar, { ...BASE_PROPS, ...props }))
  )
}

const classesOf = (el: Element): string[] => [...el.classList]

beforeEach(() => {
  shell.pathname = '/app/projects/p1/chat'
  shell.phone = false
})

afterEach(() => {
  window.localStorage.clear()
  useShellOverlays.setState({ menuOpen: false })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the app rail’s material', () => {
  it('the section frame names the project in its crumb on a desktop and in its title on an unknown page', () => {
    const desktop = render(createElement(ProjectSectionFrame, { projectId: 'p1', projectName: 'Project One', pathname: '/app/projects/p1/settings/x'  } as ComponentProps<typeof ProjectSectionFrame>, createElement('div')))
    const crumb = desktop.container.querySelector('span[title="Project One"]') as HTMLElement
    expect(classesOf(crumb)).toContain('truncate')
    expect(crumb.textContent).toBe('Project One')
    expect(desktop.container.querySelector('.max-md\\:hidden')).not.toBeNull()
    expect(desktop.container.querySelector('[data-project-selector]')).toBeNull()
    expect(desktop.container.querySelectorAll('[data-testid="shell-search"]')).toHaveLength(0)
    desktop.unmount()

    const unknown = render(createElement(ProjectSectionFrame, { projectId: 'p1', projectName: 'Project One', pathname: '/app/projects/p1/unknown'  } as ComponentProps<typeof ProjectSectionFrame>, createElement('div')))
    expect(unknown.container.querySelector('h1, h2')?.textContent).toContain('Project One')
    unknown.unmount()

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null }))
    const phone = render(createElement(ProjectSectionFrame, { projectId: 'p1', projectName: 'Project One', pathname: '/app/projects/p1/settings/x'  } as ComponentProps<typeof ProjectSectionFrame>, createElement('div')))
    expect(phone.container.querySelector('span[title="Project One"]')).toBeNull()
    expect(phone.container.querySelector('[data-testid="page-header-back"]')).toBeNull()
    expect(phone.container.querySelector('h1')?.closest('header')?.className).toContain('max-md:sr-only')
    expect(phone.container.querySelector('[data-project-selector]')).toBeNull()
    phone.unmount()
  })

  it('on a phone, floats the menu over every page and names the page and its project once: in the bar, or the chat’s own header (the owner, 2026-11-26)', () => {
    shell.phone = true
    shell.pathname = '/app/projects/p1/files'
    const { container } = render(createElement(PhoneProjectProvider, { value: 'Project One' }, createElement(AppSidebar, BASE_PROPS)))
    const bar = container.querySelector('[data-slot="phone-floating-bar"]') as HTMLElement
    expect(bar.querySelector('[data-testid="phone-menu-button"]')).not.toBeNull()
    expect(bar.querySelector('[data-testid="phone-place"]')).toHaveTextContent('DocumentsProject One')
    expect(bar.querySelectorAll('[data-testid="shell-search"]')).toHaveLength(1)
    expect(bar.querySelector('[data-testid="phone-back"]')).toBeNull()

    shell.pathname = '/app/projects/p1/setup'
    const bare = renderRail().container.querySelectorAll('[data-slot="phone-floating-bar"]')
    expect(bare[bare.length - 1]!.querySelector('[data-testid="phone-back"]')).toHaveAttribute('href', '/app/projects/p1/settings')

    expect(phoneBackTarget('/app/projects/p1/files/all', 'p1')).toBeNull()

    shell.pathname = '/app/projects/p1/chat'
    const chats = renderRail().container.querySelectorAll('[data-slot="phone-floating-bar"]')
    const chat = chats[chats.length - 1]!
    expect(chat.querySelector('[data-testid="phone-place"]')).toBeNull()
    expect(chat.querySelector('[data-testid="phone-new-chat"]')).toHaveAttribute('href', '/app/projects/p1/chat?new=1')

    expect(productionSources().some((path) => /^ui\/components\/shell\/(phone-tab-bar|phone-more-sheet|phone-project-list|project-crumb)\./.test(path))).toBe(false)
  })
})

import { describe, expect, test, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, within } from '@/test-utils'
import type { ReactNode } from 'react'
import { PhoneBarActionsSlot } from './phone-bar-actions'
import { ProjectSectionActions, ProjectSectionBack, ProjectSectionFrame } from './project-section-frame'
import { primeInboundMailWaiting, resetInboundMailWaitingForTests } from '@/hooks/use-inbound-mail-waiting'

let pathname = '/app/projects/p1/files'

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
}))

beforeEach(() => {
  pathname = '/app/projects/p1/files'
})

describe('ProjectSectionFrame', () => {
  test('a settings sub-route is still titled by its section, not by its last segment', () => {
    pathname = '/app/projects/p1/settings/members'
    render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
        <p>members body</p>
      </ProjectSectionFrame>,
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Project settings' })).toBeInTheDocument()
  })

  test.each([
    ['automation', 'settings'],
    ['office-shelf', 'files'],
  ])('a title that changes from %s to %s is simply there, with no movement of its own', (from, to) => {
    const frame = () => (
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
        <p>body</p>
      </ProjectSectionFrame>
    )
    pathname = `/app/projects/p1/${from}`
    const { rerender } = render(frame())
    pathname = `/app/projects/p1/${to}`
    rerender(frame())
    expect(screen.getByRole('heading', { level: 1 }).querySelector('.animate-text-lands')).toBeNull()
  })

  test('a section with places of its own holds their height before they arrive, and one without holds none', () => {
    const slot = () => {
      const { unmount } = render(
        <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
          <p>body</p>
        </ProjectSectionFrame>,
      )
      const className = screen.getByTestId('section-tabs-slot').className
      unmount()
      return className
    }
    for (const section of ['settings', 'automation']) {
      pathname = `/app/projects/p1/${section}`
      expect(slot()).toContain('min-h-10')
    }
    pathname = '/app/projects/p1/model'
    expect(slot()).toContain('empty:hidden')
  })

  test('on a phone a section’s action stands in the bar beside the title, so its arrival pushes nothing down', () => {
    pathname = '/app/projects/p1/automation'
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
    )
    render(
      <>
        <PhoneBarActionsSlot />
        <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
          <ProjectSectionActions>
            <button type="button">New task</button>
          </ProjectSectionActions>
        </ProjectSectionFrame>
      </>,
    )
    vi.mocked(window.matchMedia).mockRestore()
    expect(screen.getByTestId('phone-bar-actions')).toContainElement(screen.getByRole('button', { name: 'New task' }))
  })

  test('renders children only on the chat route — no page heading', () => {
    pathname = '/app/projects/p1/chat'
    render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
        <p>chat body</p>
      </ProjectSectionFrame>,
    )

    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Stadthaus Wien' })).not.toBeInTheDocument()
    expect(screen.getByText('chat body')).toBeInTheDocument()
  })

  test("the Ablage's places are words: the E-Mail-Eingang only for whoever may decide the project's mail, the open one current, the bin no place", () => {
    pathname = '/app/projects/p1/files/mail'
    const { unmount } = render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" inboundMail decisions>
        <p>mail body</p>
      </ProjectSectionFrame>,
    )
    const tabs = screen.getByTestId('files-tabs')
    const names = Array.from(tabs.querySelectorAll('a')).map((link) => link.textContent)
    expect(names).toEqual(['Files', 'Project mail', 'Decisions'])
    expect(screen.getByRole('link', { name: 'Project mail' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { level: 1, name: 'Documents' })).toBeInTheDocument()
    expect(screen.getByTestId('page-header-crumb')).toHaveTextContent(/^Stadthaus Wien·Project team$/)
    expect(screen.getByRole('banner').querySelector('h1 + p')).toBeNull()
    unmount()

    pathname = '/app/projects/p1/files'
    render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
        <p>files body</p>
      </ProjectSectionFrame>,
    )
    expect(screen.queryByTestId('files-tabs')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Documents' })).toBeInTheDocument()
    expect(screen.getByTestId('page-header-crumb')).toHaveTextContent(/^Stadthaus Wien·Project team$/)
    cleanup()
    render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" decisions>
        <p>files body</p>
      </ProjectSectionFrame>,
    )
    expect(Array.from(screen.getByTestId('files-tabs').querySelectorAll('a')).map((link) => link.getAttribute('href'))).toEqual(['/app/projects/p1/files', '/app/projects/p1/files/decisions'])
  })

  test('the E-Mail-Eingang tab writes its count as the list and the rail do, „50+“ when the read stopped at a page', () => {
    pathname = '/app/projects/p1/files/mail'
    primeInboundMailWaiting('p1', { count: 50, more: true })
    const { unmount } = render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" inboundMail>
        <p>mail body</p>
      </ProjectSectionFrame>,
    )
    const tab = screen.getByRole('link', { name: /Project mail/ })
    expect(tab).toHaveTextContent('Project mail50+')
    expect(within(tab).getByTitle('More than 50 mails wait to be filed')).toBeInTheDocument()
    unmount()
    primeInboundMailWaiting('p1', { count: 9, more: false })
    render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" inboundMail>
        <p>mail body</p>
      </ProjectSectionFrame>,
    )
    expect(screen.getByRole('link', { name: /Project mail/ })).toHaveTextContent(/^Project mail9$/)
    resetInboundMailWaitingForTests()
  })

  test('the Ablage’s head stands still: every place has its crumb, its title and its tool row, a place’s own tools at the row’s end (KAN-86)', () => {
    for (const path of ['/app/projects/p1/files', '/app/projects/p1/files/mail', '/app/projects/p1/files/mail/m1', '/app/projects/p1/files/decisions']) {
      pathname = path
      const { unmount } = render(
        <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" inboundMail decisions>
          <p>body</p>
        </ProjectSectionFrame>,
      )
      expect(screen.getByRole('heading', { level: 1 }), path).toHaveTextContent(/^Documents$/)
      expect(screen.getByTestId('page-header-crumb'), path).toHaveTextContent(/^Stadthaus Wien·Project team$/)
      const row = screen.getByTestId('files-tool-row')
      expect(row, path).toHaveClass('h-9')
      expect(row.nextElementSibling, path).toContainElement(screen.getByTestId('files-tabs'))
      unmount()
    }

    pathname = '/app/projects/p1/files/mail'
    render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" inboundMail>
        <ProjectSectionActions onTitleLine>
          <button type="button">Copy address</button>
        </ProjectSectionActions>
        <p>mail body</p>
      </ProjectSectionFrame>,
    )
    const tool = screen.getByRole('button', { name: 'Copy address' })
    expect(screen.getByTestId('files-tool-row')).toContainElement(tool)
    expect(tool.parentElement).toHaveClass('ml-auto')
    expect(screen.getByRole('heading', { level: 1 }).closest('header')).not.toContainElement(tool)
  })

  test('Offene Punkte is a place of its own: its title, its tool row, no tabs of the Ablage', () => {
    pathname = '/app/projects/p1/open-points'
    render(
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" inboundMail>
        <ProjectSectionActions>
          <button type="button">Export</button>
        </ProjectSectionActions>
      </ProjectSectionFrame>,
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Open points$/)
    expect(screen.getByTestId('page-header-crumb')).toHaveTextContent(/^Stadthaus Wien·Project team$/)
    expect(screen.getByTestId('files-tool-row')).toContainElement(screen.getByRole('button', { name: 'Export' }))
    expect(screen.queryByTestId('files-tabs')).toBeNull()
  })

  describe('the header below the rail’s width', () => {
    const show = (path: string, children: ReactNode = <p>body</p>) => {
      pathname = path
      return render(
        <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
          {children}
        </ProjectSectionFrame>,
      )
    }
    const titleLine = (): HTMLElement => screen.getByRole('banner').querySelector<HTMLElement>('[data-slot="page-header-title-line"]')!

    test('a page the bar names keeps its heading for a screen reader and takes no room', () => {
      show('/app/projects/p1/settings/members')
      expect(screen.queryByTestId('page-header-back')).toBeNull()
      const heading = screen.getByRole('heading', { level: 1, name: 'Project settings' })
      expect(heading.closest('[data-titled-above]')).not.toBeNull()
      expect(heading.className).toContain('max-md:sr-only')
    })

    test('Dateien’s places are tabs and have no way back; an opened mail hands the header its own, the one arrow', () => {
      show('/app/projects/p1/files/bin')
      expect(screen.queryByTestId('page-header-back')).toBeNull()
      cleanup()

      show('/app/projects/p1/files/mail/m1', <ProjectSectionBack href="/app/projects/p1/files/mail?status=handled" to="Project mail" />)
      const back = screen.getByTestId('page-header-back')
      expect(titleLine().firstElementChild).toContainElement(back)
      expect(back).toHaveAttribute('href', '/app/projects/p1/files/mail?status=handled')
      expect(back).toHaveAccessibleName('Back to Project mail')
      expect(back).toHaveClass('hidden', 'phone:flex')
      expect(titleLine().firstElementChild).toHaveClass('contents')
    })
  })
})

describe('the files inside the CAD program', () => {
  test('open from a link without the tabs that lead on to the mail and the decisions', () => {
    const frame = (
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien" inboundMail decisions>
        <p>files body</p>
      </ProjectSectionFrame>
    )
    const mail = () => document.querySelector('a[href="/app/projects/p1/files/mail"]')
    const { unmount } = render(frame)
    expect(mail()).not.toBeNull()
    unmount()

    vi.stubGlobal('CadHost', {})
    render(frame)
    expect(screen.getByText('files body')).toBeInTheDocument()
    expect(mail()).toBeNull()
    vi.unstubAllGlobals()
  })
})

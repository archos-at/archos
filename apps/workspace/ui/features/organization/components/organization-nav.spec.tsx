import { render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { describe, expect, test, vi } from 'vitest'
import {
  ORGANIZATION_SECTIONS,
  OrganizationNav,
  type OrganizationSectionKey,
} from './organization-nav'

const pathname = { value: '/app/organization' }

vi.mock('next/navigation', () => ({
  usePathname: () => pathname.value,
}))

const ALL_SECTIONS: OrganizationSectionKey[] = ORGANIZATION_SECTIONS.map((section) => section.key)

describe('OrganizationNav', () => {
  test('renders only the sections it was granted', () => {
    pathname.value = '/app/organization'
    render(<OrganizationNav sections={['overview', 'budgets']} />)

    expect(screen.getAllByRole('link')).toHaveLength(4)
    expect(screen.queryAllByRole('link', { name: 'Artificial intelligence' })).toHaveLength(0)
    expect(screen.queryAllByRole('link', { name: 'People & access' })).toHaveLength(0)
    expect(screen.queryAllByRole('link', { name: 'Enterprise' })).toHaveLength(0)
  })

  test('names its places in German where the office reads German, and no model a building could be', () => {
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <OrganizationNav sections={['models', 'compliance', 'enterprise']} />
      </I18nProvider>
    )
    const names = new Set(screen.getAllByRole('link').map((link) => link.textContent))
    expect([...names]).toEqual(['Künstliche Intelligenz', 'Änderungsprotokoll', 'Anmeldung & Anbindung'])
  })

  test('marks only the overview active at the bare organization path', () => {
    pathname.value = '/app/organization'
    render(<OrganizationNav sections={ALL_SECTIONS} />)

    const current = screen.getAllByRole('link', { current: 'page' })
    expect(current).toHaveLength(2)
    for (const link of current) expect(link.textContent).toBe('Overview')
  })

  test('stays active on a nested subsection route', () => {
    pathname.value = '/app/organization/models/some-detail'
    render(<OrganizationNav sections={ALL_SECTIONS} />)

    const current = screen.getAllByRole('link', { current: 'page' })
    expect(current).toHaveLength(2)
    for (const link of current) expect(link.textContent).toBe('Artificial intelligence')
  })

  test('does not mark a sibling route active on a shared prefix', () => {
    pathname.value = '/app/organization/access-log'
    render(<OrganizationNav sections={ALL_SECTIONS} />)

    expect(screen.queryAllByRole('link', { current: 'page' })).toHaveLength(0)
  })

  test('stays in view beside a long page: the nav sticks in its page-tall column, not the list that fills the nav', () => {
    render(<OrganizationNav sections={ALL_SECTIONS} />)
    const nav = screen.getByTestId('organization-nav')
    expect(nav).toHaveClass('lg:sticky', 'lg:top-9')
    for (const inside of nav.querySelectorAll('*')) expect(inside).not.toHaveClass('lg:sticky')
  })
})

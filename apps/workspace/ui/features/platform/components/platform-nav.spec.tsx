import { render, screen } from '@/test-utils'
import { describe, expect, test, vi } from 'vitest'
import { PlatformNav, PLATFORM_SECTION_GROUPS, PLATFORM_SECTIONS } from './platform-nav'

const pathname = { value: '/app/platform' }

vi.mock('next/navigation', () => ({
  usePathname: () => pathname.value,
}))

describe('PlatformNav', () => {
  test('links every platform section, twice (rail + mobile strip)', () => {
    pathname.value = '/app/platform'
    render(<PlatformNav />)

    for (const section of PLATFORM_SECTIONS) {
      const links = screen.getAllByRole('link', {
        name: new RegExp(section.key === 'overview' ? 'Overview' : '', 'i'),
      })
      expect(links.length).toBeGreaterThan(0)
    }
    expect(screen.getAllByRole('link')).toHaveLength(PLATFORM_SECTIONS.length * 2)
  })

  test('groups the rail under translated headings', () => {
    pathname.value = '/app/platform'
    render(<PlatformNav />)

    for (const heading of ['Operate', 'Quality', 'Content', 'System']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
    const grouped = PLATFORM_SECTION_GROUPS.flatMap((group) =>
      group.sections.map((section) => section.key)
    )
    expect(new Set(grouped).size).toBe(PLATFORM_SECTIONS.length)
  })

  test('labels every section from the dictionary, never with its raw key', () => {
    pathname.value = '/app/platform'
    render(<PlatformNav />)

    for (const link of screen.getAllByRole('link')) {
      expect(link.textContent).not.toMatch(/platform\.nav\./)
    }
    for (const heading of screen.getAllByRole('heading')) {
      expect(heading.textContent).not.toMatch(/platform\.nav\./)
    }
  })

  test('marks only the overview active at the bare platform path', () => {
    pathname.value = '/app/platform'
    render(<PlatformNav />)

    const current = screen.getAllByRole('link', { current: 'page' })
    expect(current).toHaveLength(2)
    for (const link of current) expect(link.textContent).toContain('Overview')
  })

  test('marks the matching subsection active, not the overview', () => {
    pathname.value = '/app/platform/countries'
    render(<PlatformNav />)

    const current = screen.getAllByRole('link', { current: 'page' })
    expect(current).toHaveLength(2)
    for (const link of current) expect(link.textContent).toContain('Countries')
  })

  test('stays active on a nested subsection route', () => {
    pathname.value = '/app/platform/countries/AT'
    render(<PlatformNav />)

    const current = screen.getAllByRole('link', { current: 'page' })
    expect(current.length).toBeGreaterThan(0)
    for (const link of current) expect(link.textContent).toContain('Countries')
  })

  test('does not mark a sibling route active on a shared prefix', () => {
    pathname.value = '/app/platform/countries-draft'
    render(<PlatformNav />)

    expect(screen.queryAllByRole('link', { current: 'page' })).toHaveLength(0)
  })
})

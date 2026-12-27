import userEvent from '@testing-library/user-event'
import { FileText } from 'lucide-react'
import { describe, expect, test, vi } from 'vitest'
import { render, screen, within } from '@/test-utils'
import { SectionNav, type SectionNavItem } from './section-nav'

vi.mock('next/navigation', () => ({ usePathname: () => '/office/storage' }))

const places = (...keys: string[]): SectionNavItem[] =>
  keys.map((key) => ({ key, href: `/office/${key}`, icon: FileText, label: key }))

describe('SectionNav on a phone', () => {
  test('names the open place and lists all of them when a strip would hide most', async () => {
    render(<SectionNav label="Office" items={places('people', 'models', 'budgets', 'storage', 'design')} rootHref="/office" pillId="p" />)
    await userEvent.click(screen.getByRole('button', { name: 'Office: storage' }))
    const links = within(screen.getByRole('menu')).getAllByRole('menuitem')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/office/people', '/office/models', '/office/budgets', '/office/storage', '/office/design'])
    expect(links.filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent)).toEqual(['storage'])
  })

  test('leaves a few places as the strip they are', () => {
    render(<SectionNav label="Files" items={places('files', 'mail', 'storage')} rootHref="/office" pillId="p" />)
    expect(screen.queryByTestId('section-picker')).toBeNull()
  })
})

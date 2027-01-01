import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { SectionLoading } from './section-loading'

let pathname = ''
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

describe('SectionLoading', () => {
  test('storage waits under its own title, in the shape its card goes on with', () => {
    pathname = '/app/organization/storage'
    render(<SectionLoading />)
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.getByTestId('storage-usage-loading')).toBeInTheDocument()
  })

  test.each(['access', 'cad', 'download-log', 'enterprise', 'models', 'screening'])('%s stands under its own title from the first moment', (section) => {
    pathname = `/app/organization/${section}`
    render(<SectionLoading />)
    expect(screen.getByRole('heading', { level: 1 })).not.toBeEmptyDOMElement()
  })

  test('a section that heads itself in its own way claims no title', () => {
    pathname = '/app/organization/design'
    render(<SectionLoading />)
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByTestId('storage-usage-loading')).toBeNull()
  })
})

import { afterEach, expect, test, vi } from 'vitest'
import { render } from '@/test-utils'
import { PageArrivals } from './page-arrivals'

let pathname = '/app/personal/chat'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

afterEach(() => {
  delete document.documentElement.dataset.navigated
})

test('the page a visit opens with is painted at once; the ones after it fade in', () => {
  const { rerender } = render(<PageArrivals />)
  expect(document.documentElement).not.toHaveAttribute('data-navigated')
  pathname = '/app/projects/p1/chat'
  rerender(<PageArrivals />)
  expect(document.documentElement).toHaveAttribute('data-navigated')
})

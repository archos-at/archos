import { afterEach, expect, test, vi } from 'vitest'
import { render } from '@/test-utils'
import { PageArrivals } from './page-arrivals'

afterEach(() => {
  delete document.documentElement.dataset.painted
  vi.restoreAllMocks()
})

test('the page a visit opens with is painted at once; what comes after it fades in', () => {
  const frames: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback))
  render(<PageArrivals />)
  expect(document.documentElement).not.toHaveAttribute('data-painted')
  frames.forEach((paint) => paint(0))
  expect(document.documentElement).toHaveAttribute('data-painted')
})

test('what React adds to a page the server already painted fades in with the first commit', () => {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ name: 'first-paint' } as PerformanceEntry])
  render(<PageArrivals />)
  expect(document.documentElement).toHaveAttribute('data-painted')
})

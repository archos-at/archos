import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { HelpSkeleton } from './help-loading'

let pathname = ''
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

describe('HelpSkeleton', () => {
  test('the index waits under a title a phone does not show, as the index does', () => {
    pathname = '/app/help'
    render(<HelpSkeleton />)
    expect(screen.getByTestId('help-index-loading')).toHaveAttribute('data-titled-above', '')
  })

  test.each(['/app/help/run-project', '/app/help/features/projects/overview'])(
    '%s waits as a page to read, not as the index',
    (address) => {
      pathname = address
      render(<HelpSkeleton />)
      expect(screen.getByTestId('help-page-loading')).not.toHaveAttribute('data-titled-above')
      expect(screen.queryByTestId('help-index-loading')).toBeNull()
    }
  )
})

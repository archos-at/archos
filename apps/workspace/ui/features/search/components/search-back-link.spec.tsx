import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { writeTrail } from '@/lib/navigation/return-trail'
import { SearchBackLink } from './search-back-link'

let query = ''
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(query),
  usePathname: () => '/app/search',
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))

beforeEach(() => {
  window.sessionStorage.clear()
  query = ''
})

describe('SearchBackLink', () => {
  test('leads back to the page the search was opened from, query and all, and names it', async () => {
    query = 'q=REI&back=%2Fapp%2Fprojects%2Fp1%2Ffiles%3Ffolder%3Df1'
    render(<SearchBackLink />)
    const link = screen.getByTestId('search-back')
    expect(link).toHaveAttribute('href', '/app/projects/p1/files?folder=f1')
    await waitFor(() => expect(link).toHaveTextContent('Back to Documents'))
  })

  test('names the project when the project said its name on the way in', async () => {
    writeTrail([{ path: '/app/projects/p1/files', label: 'Stadthaus Wien' }, { path: '/app/search' }])
    query = 'back=%2Fapp%2Fprojects%2Fp1%2Ffiles'
    render(<SearchBackLink />)
    await waitFor(() => expect(screen.getByTestId('search-back')).toHaveTextContent('Back to Stadthaus Wien'))
  })

  test('shows nothing when the search page was opened as a place of its own', () => {
    render(<SearchBackLink />)
    expect(screen.queryByTestId('search-back')).toBeNull()
  })
})

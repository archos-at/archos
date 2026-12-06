import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import type { SearchWorkspaceProps } from '@/features/search'
import type { FileShelf } from '../lib/file-shelf'
import { FileWorkspace } from './file-workspace'

const nav = vi.hoisted(() => ({ search: 'mode=search&folder=f-1&within=folder', push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  usePathname: () => '/app/shelf',
  useSearchParams: () => new URLSearchParams(nav.search),
}))

vi.mock('@/features/search', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/search')>()),
  SearchWorkspace: ({ surface, currentUserId, leading }: SearchWorkspaceProps) => (
    <div data-testid="search-workspace" data-surface={JSON.stringify(surface)} data-user={currentUserId ?? ''}>
      {leading}
    </div>
  ),
}))

beforeEach(() => {
  nav.search = 'mode=search&folder=f-1&within=folder'
  nav.push.mockClear()
  nav.replace.mockClear()
})

const shelfOf = (source: FileShelf['source']): FileShelf =>
  ({ source, projectId: source === 'project' ? 'p-1' : null, currentUserId: 'u-1' }) as FileShelf

const head = (controls: React.ReactNode) => <div data-testid="head">{controls}</div>

describe('the search mode of a shelf (FileWorkspace)', () => {
  const cases = [
    ['project', { kind: 'project', projectId: 'p-1', folderId: 'f-1' }, 'Back to documents'],
    ['office', { kind: 'office_shelf', folderId: 'f-1' }, 'Back to the filing'],
    ['personal', { kind: 'personal', folderId: 'f-1' }, 'Back to the filing'],
  ] as const
  for (const [source, surface, back] of cases) {
    it(`opens for the ${source} shelf: its head keeps its place with the way back in its tools, the search under it`, async () => {
      render(<FileWorkspace shelf={shelfOf(source)} renderHeader={head} />)
      const search = screen.getByTestId('search-workspace')
      expect(JSON.parse(search.dataset.surface!)).toEqual(surface)
      expect(search).toHaveAttribute('data-user', 'u-1')
      const close = within(screen.getByTestId('head')).getByTestId('shelf-search-close')
      expect(close).toHaveTextContent(back)
      await userEvent.click(close)
      expect(nav.push).toHaveBeenCalledWith('/app/shelf?folder=f-1&within=folder', { scroll: false })
    })
  }

  it('searches the whole shelf from inside a folder until the reader chooses „Dieser Ordner“', async () => {
    nav.search = 'mode=search&folder=f-1'
    render(<FileWorkspace shelf={shelfOf('project')} renderHeader={head} />)
    expect(JSON.parse(screen.getByTestId('search-workspace').dataset.surface!)).toEqual({ kind: 'project', projectId: 'p-1', folderId: null })
    await userEvent.click(screen.getByTestId('search-within-folder'))
    expect(nav.replace).toHaveBeenCalledWith('/app/shelf?mode=search&folder=f-1&within=folder', { scroll: false })
  })

  it('offers no choice of place at the root of the shelf', () => {
    nav.search = 'mode=search'
    render(<FileWorkspace shelf={shelfOf('office')} renderHeader={head} />)
    expect(screen.queryByTestId('search-within')).not.toBeInTheDocument()
  })
})

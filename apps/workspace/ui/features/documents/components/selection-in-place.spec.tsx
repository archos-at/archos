import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { shelfGet } from '@/test-utils/shelf-handlers'
import { OfficeShelfWorkspace } from './office-shelf-workspace'
import { resetPreviewStore } from './project-file-workspace.fixtures'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: { acceptedTypes: '.pdf', acceptedMimeTypes: ['application/pdf'], maxTotalSizeMB: 1, maxFileSize: 1, maxTotalSize: 1, maxFileCount: 1 },
  }),
}))

vi.mock('./file-name', async (importOriginal) => {
  const { FileName, ...rest } = await importOriginal<typeof import('./file-name')>()
  return {
    ...rest,
    FileName: (props: ComponentProps<typeof FileName>): ReactNode => (
      <span data-testid="name" data-first-line-inset={props.firstLineInset}>
        <FileName {...props} />
      </span>
    ),
  }
})

const DOCUMENTS = [1, 2].map((nth) => ({
  id: `doc-${nth}`,
  filename: `Plan_${nth}.pdf`,
  fileSize: nth * 1000,
  contentType: 'application/pdf',
  status: 'completed',
  createdAt: `2026-01-0${nth}T00:00:00Z`,
  errorMessage: null,
}))
const FOLDERS = [{ id: 'details', name: 'Details', path: 'Details', parentId: null, createdAt: '2026-01-01T00:00:00Z' }]

async function openShelf(view: 'cards' | 'list'): Promise<void> {
  window.localStorage.setItem('files.view', view)
  render(<OfficeShelfWorkspace canManage />)
  await screen.findAllByText(/Plan_1/)
  await screen.findByText('Details')
}

const toggle = (): HTMLElement => screen.getByTestId('selection-start')

beforeEach(() => {
  server.use(
    http.get('/api/office-shelf/folders', () => HttpResponse.json({ folders: FOLDERS })),
    shelfGet('office_shelf', '/api/documents', () => HttpResponse.json({ documents: DOCUMENTS, nextCursor: null, canManage: true })),
    http.get('/api/documents/:id/preview', () => HttpResponse.json({ url: null }))
  )
})
afterEach(() => {
  window.localStorage.clear()
  resetPreviewStore()
})

describe('the control that starts a selection', () => {
  it('stays where it was pressed, keeps the focus and is the way out', async () => {
    await openShelf('list')
    const pressed = toggle()
    expect(pressed).toHaveAccessibleName('Select')
    await userEvent.click(pressed)
    expect(await screen.findByTestId('selection-bar')).toBeInTheDocument()
    expect(toggle()).toBe(pressed)
    expect(pressed).toHaveFocus()
    expect(pressed).toHaveAccessibleName('Done')

    await userEvent.keyboard(' ')
    await waitFor(() => expect(screen.queryByTestId('selection-bar')).toBeNull())
    expect(pressed).toHaveFocus()
    expect(pressed).toHaveAccessibleName('Select')

    await userEvent.keyboard('{Enter}')
    expect(await screen.findByTestId('selection-bar')).toBeInTheDocument()
  })

  it('keeps room for both words, so its neighbours stand still', async () => {
    await openShelf('list')
    const words = (): string => toggle().textContent ?? ''
    const before = words()
    await userEvent.click(toggle())
    expect(words()).toBe(before)
  })

  it('takes the focus when the bar is closed, which goes with its own ✕', async () => {
    await openShelf('list')
    await userEvent.click(toggle())
    await userEvent.click(await screen.findByTestId('selection-done'))
    await waitFor(() => expect(screen.queryByTestId('selection-bar')).toBeNull())
    expect(toggle()).toHaveFocus()
  })
})

describe('what is listed while a selection starts', () => {
  const cellsOf = (row: HTMLElement): HTMLElement[] => Array.from(row.querySelectorAll<HTMLElement>('td'))

  it('keeps every column of a row and puts the mark where the ⋯ stood', async () => {
    await openShelf('list')
    const rows = [...screen.getAllByTestId('file-list-row'), screen.getByTestId('folder-row-details')]
    const before = rows.map(cellsOf)
    const heads = screen.getAllByRole('columnheader', { hidden: true })
    await userEvent.click(toggle())
    await waitFor(() => expect(screen.getAllByTestId('file-list-check')).toHaveLength(DOCUMENTS.length))
    expect(rows.map(cellsOf)).toEqual(before)
    expect(screen.getAllByRole('columnheader', { hidden: true })).toEqual(heads)
    for (const row of rows) expect(within(cellsOf(row).at(-1)!).getByRole('checkbox')).toBeInTheDocument()
  })

  it('keeps the room beside a tile’s name, so no name wraps anew and no tile changes its height', async () => {
    await openShelf('cards')
    const insets = (): (string | undefined)[] => screen.getAllByTestId('name').map((name) => name.dataset.firstLineInset)
    const before = insets()
    expect(Number(before[0])).toBeGreaterThan(0)
    await userEvent.click(toggle())
    await waitFor(() => expect(screen.getAllByTestId('file-card-check')).toHaveLength(DOCUMENTS.length))
    expect(insets()).toEqual(before)
  })

  it('keeps the chevron’s room on a folder’s tile, so its name is cut where it was and not under the mark', async () => {
    await openShelf('cards')
    const chevron = screen.getByTestId('folder-card-details').querySelector('[data-slot=folder-opens]')
    await userEvent.click(toggle())
    await screen.findByTestId('folder-card-check')
    expect(chevron).toBeInTheDocument()
    expect(chevron).toHaveClass('invisible')
  })

  it('ends with the bar’s room, which the bar takes when it arrives and gives back when it goes', async () => {
    await openShelf('list')
    const room = screen.getByTestId('listing-end-room')
    expect(room).toHaveClass('h-17')
    await userEvent.click(toggle())
    expect(room).toHaveClass('h-0')
    await userEvent.click(toggle())
    expect(room).toHaveClass('h-17')
  })
})

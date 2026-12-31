import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor, within } from '@/test-utils'

const api = vi.hoisted(() => ({ findServerFile: vi.fn(), listLinkedFolders: vi.fn(), fileIntoProject: vi.fn() }))
const push = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/file-server-client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/app/projects/p1/chat/c1', useSearchParams: () => new URLSearchParams() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock('@/features/knowledge/file-preview', () => ({
  PdfViewerDialog: ({ open, fileName, page, highlight, headerActions, onOpenChange }: ComponentProps<typeof PdfViewerDialog>) =>
    open && (
      <div role="dialog" aria-label={fileName} data-page={page} data-highlight={highlight}>
        {headerActions}
        <button onClick={() => onOpenChange(false)}>Close</button>
      </div>
    ),
}))

import type { PdfViewerDialog } from '@/features/knowledge/file-preview'
import { openServerFile } from '@/shared/navigation/server-file-link'
import { serverHref } from '@/shared/navigation/server-href'
import { FollowedServerFile } from './followed-server-file'

const PLAN = '/server/2024_017 Lindengasse/02 Pläne/Grundriss EG.pdf'
const LETTER = '/server/2024_017 Lindengasse/03 Schriftverkehr/Protokoll 04.docx'
const follow = (href: string): boolean => {
  let shown = false
  act(() => {
    shown = openServerFile(href)
  })
  return shown
}

beforeEach(() => {
  vi.clearAllMocks()
  api.listLinkedFolders.mockResolvedValue({ folders: [], mayKeep: true })
  api.findServerFile.mockImplementation((_project: string, path: string) => Promise.resolve({ path, kind: 'file', size: 2_048, modified: '2026-12-01T08:00:00Z' }))
})

describe('a link to a file of the office’s server, followed in a chat', () => {
  it('shows the file at the place it names, and leaves the chat where it is', async () => {
    render(<FollowedServerFile />)
    expect(follow(`${serverHref('p1', PLAN)}?page=3&highlight=Treppenhaus`)).toBe(true)
    const viewer = await screen.findByRole('dialog', { name: 'Grundriss EG.pdf' })
    expect(viewer).toHaveAttribute('data-page', '3')
    expect(viewer).toHaveAttribute('data-highlight', 'Treppenhaus')
    await userEvent.click(within(viewer).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(push).not.toHaveBeenCalled()
  })

  it('copies it into the project from there', async () => {
    api.fileIntoProject.mockResolvedValue({ files: [{ path: PLAN, name: 'Grundriss EG.pdf', status: 'kept', documentId: 'd1' }] })
    render(<FollowedServerFile />)
    follow(serverHref('p1', PLAN))
    await userEvent.click(await screen.findByTestId('server-viewer-keep'))
    expect(api.fileIntoProject).toHaveBeenCalledWith('p1', { paths: [PLAN], sameName: 'ask' })
    expect(await screen.findByTestId('server-viewer-in-project')).toHaveAttribute('href', expect.stringContaining('d1'))
  })

  it('offers no copy to who may not file into the project', async () => {
    api.listLinkedFolders.mockResolvedValue({ folders: [], mayKeep: false })
    render(<FollowedServerFile />)
    follow(serverHref('p1', LETTER))
    expect(await screen.findByText(/2 kB/)).toBeVisible()
    expect(screen.queryByTestId('server-viewer-keep')).toBeNull()
  })

  it('shows the quoted words of a file another program opens', async () => {
    render(<FollowedServerFile />)
    follow(`${serverHref('p1', LETTER)}?highlight=Die%20Attika%20wird%20erh%C3%B6ht.`)
    expect(await screen.findByTestId('server-program-file-passage')).toHaveTextContent('Die Attika wird erhöht.')
  })

  it.each([
    ['is no longer there', () => api.findServerFile.mockResolvedValue(null)],
    ['cannot be reached', () => api.findServerFile.mockRejectedValue(new Error('away'))],
  ])('leads to the folder of a file that %s, which says why', async (_, happens) => {
    happens()
    render(<FollowedServerFile />)
    follow(serverHref('p1', PLAN))
    await waitFor(() => expect(push).toHaveBeenCalledWith(serverHref('p1', PLAN)))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('leaves a folder, a document of the project and a page without this to the link itself', () => {
    const { unmount } = render(<FollowedServerFile />)
    expect(follow(serverHref('p1', '/server/2024_017 Lindengasse'))).toBe(false)
    expect(follow('/app/projects/p1/files?doc=d1')).toBe(false)
    unmount()
    expect(follow(serverHref('p1', PLAN))).toBe(false)
  })
})

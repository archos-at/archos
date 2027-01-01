import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { existing, findFileButton, inProjectFrame, resetPreviewStore } from '@/features/documents/components/project-file-workspace.fixtures'
import { server } from '@/mocks/server'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor, within } from '@/test-utils'
import type { LinkedFolder } from '@/lib/file-server/wire'
import { linkedFolder } from '../fixtures'
import { FilesWithServer } from './files-with-server'

const api = vi.hoisted(() => ({ listLinkedFolders: vi.fn(), askNewerOnServer: vi.fn(), fileIntoProject: vi.fn(), listKeepRuns: vi.fn(async () => ({ runs: [] })) }))
vi.mock('@/adapters/api/file-server-client', () => api)
const office = vi.hoisted(() => ({ changed: (): unknown => undefined }))
vi.mock('../hooks/use-office-events', () => ({ useOfficeEvents: (changed: () => unknown) => void (office.changed = changed) }))
vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({ authRequired: true, fileUpload: { acceptedTypes: '.pdf', acceptedMimeTypes: ['application/pdf'], maxFileSize: 1024, maxTotalSize: 1024, maxFileCount: 10 } }),
}))
const place = vi.hoisted(() => ({ search: '' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(place.search),
}))

const FOLDERS = [{ id: 'f-plans', parentId: null, name: 'Pläne', path: 'Pläne' }]

async function filesNextTo(folders: LinkedFolder[], mayKeep = true): Promise<void> {
  api.listLinkedFolders.mockResolvedValue({ folders })
  render(
    inProjectFrame(<FilesWithServer projectId="proj-1" projectName="Test" collectionName="test-coll" initialFolders={FOLDERS} place={{ folders, mayLink: false, mayKeep, serverName: null, mayConnect: false, request: null, askedBy: [] }} />)
  )
  await findFileButton(/EG\.pdf/)
}

beforeEach(() => {
  api.askNewerOnServer.mockReset().mockResolvedValue({ documents: [] })
  resetPreviewStore()
  place.search = ''
  server.use(
    http.get('/api/documents', ({ request }) => HttpResponse.json({ documents: [{ ...existing, folderId: new URL(request.url).searchParams.get('folderId') === 'f-plans' ? 'f-plans' : null }], nextCursor: null })),
    http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: FOLDERS }))
  )
})

describe('the project’s own files next to the office’s server', () => {
  it('are called so where a folder of the server belongs to the project', async () => {
    await filesNextTo([linkedFolder()])
    const own = screen.getByRole('heading', { name: 'In the project' })
    const onServer = screen.getByRole('heading', { name: 'On the office server' })
    expect(onServer.compareDocumentPosition(own)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('say in one line which copies are older, and bring the chosen ones up to date', async () => {
    const at = '/server/2024_017 Lindengasse/02 Pläne'
    const one = (documentId: string, name: string, path: string, isNextIndex = false) => ({ documentId, name, path: `${at}/${path}`, modified: '2026-12-21T08:00:00.000Z', isNextIndex })
    api.askNewerOnServer.mockResolvedValueOnce({ documents: [one('d1', 'EG.pdf', 'EG.pdf'), one('d2', 'OG.pdf', 'OG.pdf'), one('d3', 'S-101_D.pdf', 'S-101_E.pdf', true)] })
    api.fileIntoProject.mockImplementation((_project: string, { paths }: { paths: string[] }) => Promise.resolve({ files: paths.map((path) => ({ path, name: path, status: 'new_version', documentId: 'd' })) }))
    await filesNextTo([linkedFolder()])
    expect(await screen.findByTestId('older-copies')).toHaveTextContent('3 copies are newer on the office server.')
    await userEvent.click(screen.getByTestId('older-copies-open'))
    const dialog = await screen.findByTestId('older-copies-dialog')
    expect(dialog).toHaveTextContent('S-101_D.pdf becomes S-101_E.pdf')
    await userEvent.click(within(dialog).getAllByTestId('older-copy')[1])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update 2 copies' }))
    await waitFor(() => expect(screen.queryByTestId('older-copies')).toBeNull())
    expect(api.fileIntoProject.mock.calls).toEqual([
      ['proj-1', { paths: [`${at}/EG.pdf`] }],
      ['proj-1', { paths: [`${at}/S-101_E.pdf`], documentId: 'd3' }],
    ])
  })

  it('name the next index, and file a change of the copied one before it', async () => {
    const at = '/server/2024_017 Lindengasse/02 Pläne'
    api.askNewerOnServer.mockResolvedValueOnce({ documents: [{ documentId: 'd3', name: 'S-101_C.pdf', path: `${at}/S-101_D.pdf`, modified: '2026-12-21T08:00:00.000Z', isNextIndex: true, changed: `${at}/S-101_C.pdf` }] })
    api.fileIntoProject.mockReset().mockImplementation((_project: string, { paths }: { paths: string[] }) => Promise.resolve({ files: paths.map((path) => ({ path, name: path, status: 'new_version', documentId: 'd3' })) }))
    await filesNextTo([linkedFolder()])
    expect(await screen.findByTestId('older-copies')).toHaveTextContent('S-101_D.pdf, the next index of S-101_C.pdf')
    await userEvent.click(screen.getByTestId('older-copies-open'))
    expect(await screen.findByTestId('older-copies-dialog')).toHaveTextContent('S-101_C.pdf is updated, then becomes S-101_D.pdf')
    await userEvent.click(screen.getByTestId('older-copies-update'))
    await waitFor(() => expect(screen.queryByTestId('older-copies')).toBeNull())
    expect(api.fileIntoProject.mock.calls).toEqual([
      ['proj-1', { paths: [`${at}/S-101_C.pdf`] }],
      ['proj-1', { paths: [`${at}/S-101_D.pdf`], documentId: 'd3' }],
    ])
  })

  it('keep saying what is newer while the server is asked again, and while it is away', async () => {
    const newer = (documentId: string, name: string) => ({ documentId, name, path: `/server/L/${name}`, modified: '2026-12-21T08:00:00.000Z', isNextIndex: false })
    api.askNewerOnServer.mockResolvedValueOnce({ documents: [newer(existing.id, 'EG.pdf'), newer('d2', 'OG.pdf')] }).mockReturnValue(new Promise(() => undefined))
    api.fileIntoProject.mockReset().mockResolvedValue({ files: [{ path: '/server/L/OG.pdf', name: 'OG.pdf', status: 'new_version', documentId: 'd2' }] })
    await filesNextTo([linkedFolder()])
    await userEvent.click(await screen.findByTestId('older-copies-open'))
    await userEvent.click(within(await screen.findByTestId('older-copies-dialog')).getAllByTestId('older-copy')[0])
    await userEvent.click(screen.getByTestId('older-copies-update'))
    await waitFor(() => expect(screen.getByTestId('older-copies')).toHaveTextContent('EG.pdf'))
    expect(screen.getByTestId('newer-on-server')).toBeVisible()
    api.listLinkedFolders.mockResolvedValue({ folders: [linkedFolder({ connected: false })] })
    act(() => void office.changed())
    await waitFor(() => expect(screen.queryByTestId('older-copies')).toBeNull())
    expect(screen.getByTestId('newer-on-server')).toBeVisible()
  })

  it('offer no update to who may not copy', async () => {
    api.askNewerOnServer.mockResolvedValue({ documents: [{ documentId: existing.id, name: 'EG.pdf', path: '/server/L/EG.pdf', modified: '2026-12-21T08:00:00.000Z', isNextIndex: false }] })
    await filesNextTo([linkedFolder()], false)
    expect(await screen.findByTestId('newer-on-server')).toBeVisible()
    expect(screen.queryByTestId('older-copies')).toBeNull()
  })

  it('need no name where no folder does', async () => {
    await filesNextTo([])
    expect(screen.queryByRole('heading', { name: 'In the project' })).toBeNull()
  })

  it('need no name inside one of the project’s own folders', async () => {
    place.search = 'folder=f-plans'
    await filesNextTo([linkedFolder()])
    expect(screen.queryByRole('heading', { name: 'In the project' })).toBeNull()
  })

  it('say on the file itself that something newer lies there', async () => {
    api.askNewerOnServer.mockResolvedValue({ documents: [{ documentId: existing.id, path: '/server/2024_017 Lindengasse/EG_B.pdf', modified: '2026-12-21T08:00:00.000Z' }] })
    await filesNextTo([linkedFolder()])
    const [mark] = await screen.findAllByTestId('newer-on-server')
    expect(mark).toHaveAccessibleName(/EG_B\.pdf.*Dec 21/)
  })

  it.each([
    ['no folder is linked', []],
    ['the server is away', [linkedFolder({ connected: false })]],
  ])('ask nothing of it where %s', async (_, folders) => {
    await filesNextTo(folders)
    expect(api.askNewerOnServer).not.toHaveBeenCalled()
    expect(screen.queryByTestId('newer-on-server')).toBeNull()
  })
})

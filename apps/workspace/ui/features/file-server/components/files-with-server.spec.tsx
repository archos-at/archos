import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { existing, findFileButton, inProjectFrame, resetPreviewStore } from '@/features/documents/components/project-file-workspace.fixtures'
import { server } from '@/mocks/server'
import { render, screen } from '@/test-utils'
import type { LinkedFolder } from '@/lib/file-server/wire'
import { linkedFolder } from '../fixtures'
import { FilesWithServer } from './files-with-server'

const api = vi.hoisted(() => ({ listLinkedFolders: vi.fn(), askNewerOnServer: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)
vi.mock('../hooks/use-office-events', () => ({ useOfficeEvents: vi.fn() }))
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

async function filesNextTo(folders: LinkedFolder[]): Promise<void> {
  api.listLinkedFolders.mockResolvedValue({ folders })
  render(
    inProjectFrame(<FilesWithServer projectId="proj-1" projectName="Test" collectionName="test-coll" initialFolders={FOLDERS} place={{ folders, mayLink: false, mayKeep: true, serverName: null, mayConnect: false, request: null }} />)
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

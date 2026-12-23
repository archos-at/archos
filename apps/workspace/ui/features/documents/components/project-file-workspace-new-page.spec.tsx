import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { useNewPageOffer } from '@/hooks/use-new-page-offer'
import { ProjectFileWorkspace } from './project-file-workspace'
import { OfficeShelfWorkspace } from './office-shelf-workspace'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { existing, resetPreviewStore } from './project-file-workspace.fixtures'
import { createdPage, pageRoute } from '../hooks/new-page.fixtures'

let searchParams = new URLSearchParams()
const routerPush = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => searchParams,
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 'reading'), dismiss: vi.fn() },
}))

const media = vi.hoisted(() => ({ phone: false }))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => media.phone }))

vi.mock('@/components/shell/project-section-frame', () => ({
  ProjectSectionActions: ({ children }: { children: ReactNode }) => children,
  ProjectSectionTabActions: () => null,
  useSectionTabActionsSlot: () => false,
  ProjectSectionPlace: () => null,
  useSectionPlaceSlot: () => false,
  useSectionToolTier: () => null,
  SectionLevelTools: () => null,
  useSectionNewFolder: () => null,
  useSectionPrimaryYields: () => false,
  useInSectionToolRow: () => false,
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const FOLDERS = [
  { id: 'f-site', name: 'Baustelle', parentId: null, path: '/Baustelle' },
  { id: 'f-empty', name: 'Leer', parentId: null, path: '/Leer' },
]
const NEW_PAGE_CONTROLS = ['files-new-page', 'files-upload-new-page', 'files-tools-new-page', 'files-empty-new-page', 'listing-new-page', 'folder-action-new-page-f-site']

const openId = () => useFilePreviewStore.getState().file?.id ?? null

const project = (props: Partial<Parameters<typeof ProjectFileWorkspace>[0]> = {}) => (
  <ProjectFileWorkspace projectId="proj-1" projectName="Test" collectionName="test-coll" initialFiles={[existing]} initialFolders={FOLDERS} {...props} />
)

let route = pageRoute()

beforeEach(() => {
  vi.clearAllMocks()
  searchParams = new URLSearchParams()
  media.phone = false
  resetPreviewStore()
  window.localStorage.clear()
  route = pageRoute()
  server.use(
    http.get('/api/documents', ({ request }) =>
      HttpResponse.json({ documents: new URL(request.url).searchParams.get('folderId') === 'f-empty' ? [] : [existing], nextCursor: null, canManage: true })
    ),
    http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: FOLDERS })),
    http.get('/api/office-shelf/folders', () => HttpResponse.json({ folders: [] })),
    route.handler,
  )
})
afterEach(() => {
  media.phone = false
})

describe('a new page in Files', () => {
  it('is one press in the header: made in the open folder, open before the listing has it, and then listed', async () => {
    searchParams = new URLSearchParams('folder=f-site')
    let reloads = 0
    server.use(
      http.get('/api/documents', () => {
        reloads += 1
        const page = { ...existing, id: 'page-1', filename: 'Untitled page.md', contentType: 'text/markdown', folderId: 'f-site' }
        return HttpResponse.json({ documents: route.asked.length > 0 ? [page] : [], nextCursor: null })
      }),
    )
    render(project({ initialFiles: undefined }))
    const press = await screen.findByTestId('files-new-page')
    expect(press).toHaveAccessibleName('New page')
    expect(press).toHaveAttribute('data-attr', 'files-new-page')
    await waitFor(() => expect(reloads).toBeGreaterThan(0))

    await userEvent.click(press)

    await waitFor(() => expect(openId()).toBe('page-1'))
    expect(route.asked).toEqual([{ projectId: 'proj-1', title: 'Untitled page', folderId: 'f-site' }])
    expect(useFilePreviewStore.getState().context).toMatchObject({ projectId: 'proj-1', canManage: true })
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith(expect.stringContaining('doc=page-1'), { scroll: false }))
    expect(await screen.findByText('Untitled page')).toBeInTheDocument()
    expect(screen.queryByText('Untitled page.md')).not.toBeInTheDocument()
  })

  it('is busy while it is made, says so, and takes no second press from any of its controls', async () => {
    route = pageRoute({ held: true })
    server.use(route.handler)
    render(project())
    const press = await screen.findByTestId('files-new-page')

    fireEvent.click(press)
    await waitFor(() => expect(press).toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByText('Creating the page')).toHaveAttribute('role', 'status')
    fireEvent.click(press)
    await userEvent.click(screen.getByTestId('project-upload-trigger'))
    expect(await screen.findByTestId('files-upload-new-page')).toHaveAttribute('aria-disabled', 'true')

    route.release()
    await waitFor(() => expect(openId()).toBe('page-1'))
    expect(route.asked).toHaveLength(1)
    expect(screen.queryByText('Creating the page')).not.toBeInTheDocument()
  })

  it('heads the upload menu', async () => {
    render(project())
    await userEvent.click(await screen.findByTestId('project-upload-trigger'))
    const items = await screen.findAllByRole('menuitem')
    expect(items[0]).toBe(screen.getByTestId('files-upload-new-page'))
    await userEvent.click(items[0])
    await waitFor(() => expect(openId()).toBe('page-1'))
  })

  it('is made inside a folder from that folder’s menu, without leaving the level', async () => {
    render(project())
    fireEvent.contextMenu(await screen.findByTestId('folder-card-f-site'))
    const inside = await screen.findByTestId('folder-action-new-page-f-site')
    expect(inside).toHaveTextContent('Create page inside')
    expect(inside).toHaveAttribute('data-attr', 'folder-new-page')
    await userEvent.click(inside)

    await waitFor(() => expect(openId()).toBe('page-1'))
    expect(route.asked).toEqual([{ projectId: 'proj-1', title: 'Untitled page', folderId: 'f-site' }])
    expect(routerPush).not.toHaveBeenCalledWith(expect.stringContaining('folder=f-site'), expect.anything())
  })

  it('stands beside the upload on an empty folder and on an empty shelf, which keeps the ink', async () => {
    searchParams = new URLSearchParams('folder=f-empty')
    const { unmount } = render(project({ initialFiles: undefined }))
    expect(await screen.findByTestId('files-empty-new-page')).toHaveAccessibleName('New page')
    unmount()

    searchParams = new URLSearchParams()
    server.use(
      http.get('/api/documents', () => HttpResponse.json({ documents: [], nextCursor: null })),
      http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [] })),
    )
    render(project({ initialFiles: [], initialFolders: [] }))
    const press = await screen.findByTestId('files-empty-new-page')
    expect(press).not.toHaveClass('bg-primary')
    expect(screen.getByTestId('files-new-page')).not.toHaveClass('bg-primary')
    expect(screen.getByRole('button', { name: 'Upload documents' })).toHaveClass('bg-primary')
    await userEvent.click(press)
    await waitFor(() => expect(route.asked).toEqual([{ projectId: 'proj-1', title: 'Untitled page', folderId: null }]))
  })

  it('is in the phone’s create button and in its tools', async () => {
    media.phone = true
    render(project())
    const create = await screen.findByRole('button', { name: 'Create or upload' })
    expect(screen.queryByTestId('files-new-page')).not.toBeInTheDocument()
    await userEvent.click(create)
    expect(await screen.findByTestId('files-upload-new-page')).toHaveTextContent('New page')
    await userEvent.keyboard('{Escape}')

    await userEvent.click(screen.getByTestId('files-more'))
    const inTools = await screen.findByTestId('files-tools-new-page')
    expect(within(inTools.closest('[role="menu"]') as HTMLElement).getAllByRole('menuitem')[0]).toBe(inTools)
    await userEvent.click(inTools)
    await waitFor(() => expect(openId()).toBe('page-1'))
  })

  it('goes to the office library from the office library', async () => {
    server.use(
      http.post('/api/pages', async ({ request }) => {
        route.asked.push((await request.json()) as (typeof route.asked)[number])
        return HttpResponse.json({ page: createdPage({ scope: 'office_shelf', projectId: null }) }, { status: 201 })
      }),
    )
    render(<OfficeShelfWorkspace canManage />)
    await userEvent.click(await screen.findByTestId('files-new-page'))
    await waitFor(() => expect(openId()).toBe('page-1'))
    expect(route.asked).toEqual([{ scope: 'office_shelf', title: 'Untitled page', folderId: null }])
  })

  it('is what a colleague adds to the office library, whose files and folders are kept by who manages it', async () => {
    render(<OfficeShelfWorkspace canManage={false} />)
    expect(await screen.findByTestId('files-new-page')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upload documents' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New folder' })).not.toBeInTheDocument()
  })

  it('is offered nowhere to a person who may only read', async () => {
    server.use(http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [], rootAccess: 'read' })))
    const seen: unknown[] = []
    function Outside(): null {
      seen.push(useNewPageOffer())
      return null
    }
    render(
      <>
        {project({ initialFolders: [], initialRootAccess: 'read' })}
        <Outside />
      </>,
    )
    expect(await screen.findByText('EG.pdf')).toBeInTheDocument()
    for (const control of NEW_PAGE_CONTROLS) expect(screen.queryByTestId(control)).not.toBeInTheDocument()
    expect(seen.every((offer) => offer === null)).toBe(true)
  })
})

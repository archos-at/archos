import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { server } from '@/mocks/server'
import { toFileItem } from '../lib/file-item'
import { useNewPageOffer } from '@/hooks/use-new-page-offer'
import { ProjectFileWorkspace } from './project-file-workspace'
import { OfficeShelfWorkspace } from './office-shelf-workspace'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { existing, resetPreviewStore } from './project-file-workspace.fixtures'
import { createdPage, pageRoute } from '../hooks/new-page.fixtures'
import { newPageGivenUp } from '../pages/lib/new-page-opening'
import { pageOpened } from '../pages/lib/open-pages'
import { useNewPagesLeft } from '../lib/new-pages-left'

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
vi.mock('@/hooks/use-coarse-pointer', () => ({ useCoarsePointer: () => false }))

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
const NEW_PAGE_CONTROLS = ['files-add', 'files-new-page', 'files-empty-new-page', 'listing-new-page', 'folder-action-new-page-f-site']

const openAdd = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'New' }))
  return (await screen.findAllByRole('menuitem')).map((entry) => entry.dataset.testid)
}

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
  window.sessionStorage.clear()
  useNewPagesLeft.setState({ leaving: new Map() })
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
  newPageGivenUp()
})

describe('a new page in Files', () => {
  it('is made in the open folder, open before the listing has it, and then listed', async () => {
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
    await waitFor(() => expect(reloads).toBeGreaterThan(0))
    await openAdd()
    const entry = screen.getByTestId('files-new-page')
    expect(entry).toHaveAttribute('data-attr', 'files-new-page')

    await userEvent.click(entry)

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
    const press = await screen.findByRole('button', { name: 'New' })
    await openAdd()

    await userEvent.click(screen.getByTestId('files-new-page'))
    await waitFor(() => expect(press).toHaveAttribute('aria-busy', 'true'))
    expect(press).toBeDisabled()
    expect(screen.getAllByText('Creating the page').some((said) => said.getAttribute('role') === 'status')).toBe(true)
    fireEvent.contextMenu(screen.getByText('EG.pdf').closest('.arrives') as HTMLElement)

    route.release()
    await waitFor(() => expect(openId()).toBe('page-1'))
    expect(route.asked).toHaveLength(1)
    expect(screen.queryByText('Creating the page')).not.toBeInTheDocument()
  })

  it('stands in the one menu everything is added from: a page, a folder, files, a folder of files, what Notion exported', async () => {
    render(project())
    expect(await openAdd()).toEqual(['files-new-page', 'files-new-folder', 'project-upload-files-item', 'project-upload-folder-item', 'files-upload-import-pages'])
    expect(screen.getByTestId('project-upload-limits')).toHaveTextContent('PDF, DOCX')
    await userEvent.click(screen.getByTestId('files-new-page'))
    await waitFor(() => expect(openId()).toBe('page-1'))
  })

  it('is not all the menu makes: a folder is named and made in the open folder', async () => {
    searchParams = new URLSearchParams('folder=f-site')
    const made: unknown[] = []
    server.use(
      http.post('/api/projects/:projectId/folders', async ({ request }) => {
        made.push(await request.json())
        return HttpResponse.json({ folder: { id: 'f-new', name: 'Fotos', parentId: 'f-site', path: '/Baustelle/Fotos' } }, { status: 201 })
      }),
    )
    render(project({ initialFiles: undefined }))
    await openAdd()
    await userEvent.click(screen.getByTestId('files-new-folder'))
    const name = await screen.findByRole('textbox', { name: 'New folder name' })
    expect(name).toHaveFocus()
    await userEvent.type(name, 'Fotos{Enter}')
    await waitFor(() => expect(made).toEqual([{ name: 'Fotos', parentId: 'f-site' }]))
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

  it('stands beside the upload on an empty folder and on an empty shelf, where the upload keeps the ink', async () => {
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
    expect(screen.getByRole('button', { name: 'Upload documents' })).toHaveClass('bg-primary')
    await userEvent.click(press)
    await waitFor(() => expect(route.asked).toEqual([{ projectId: 'proj-1', title: 'Untitled page', folderId: null }]))
  })

  it.each([false, true])('leaves the first folder of an empty shelf in the same menu (phone: %s)', async (phone) => {
    media.phone = phone
    server.use(
      http.get('/api/documents', () => HttpResponse.json({ documents: [], nextCursor: null })),
      http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [] })),
    )
    render(project({ initialFiles: [], initialFolders: [] }))
    expect(await openAdd()).toContain('files-new-folder')
  })

  it('is in the same menu on a phone, and in no second one', async () => {
    media.phone = true
    render(project())
    expect((await openAdd()).slice(0, 3)).toEqual(['files-new-page', 'files-new-folder', 'project-upload-files-item'])
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByTestId('files-more'))
    const tools = within(await screen.findByRole('menu')).getAllByRole('menuitem')
    expect(tools.map((tool) => tool.dataset.testid)).not.toEqual(expect.arrayContaining(['files-new-page', 'files-new-folder']))
  })

  it('leaves the phone’s menu in reach in an empty folder, where it is the only ink', async () => {
    media.phone = true
    searchParams = new URLSearchParams('folder=f-empty')
    render(project({ initialFiles: undefined }))
    expect(await screen.findByRole('button', { name: 'Upload documents' })).not.toHaveClass('bg-primary')
    expect(screen.getByTestId('files-empty-new-page')).toBeInTheDocument()
    expect(within(screen.getByTestId('files-upload-fab')).getByRole('button', { name: 'New' })).toHaveClass('bg-primary')
    expect(await openAdd()).toContain('files-new-folder')
  })

  it('goes to the office library from the office library', async () => {
    server.use(
      http.post('/api/pages', async ({ request }) => {
        route.asked.push((await request.json()) as (typeof route.asked)[number])
        return HttpResponse.json({ page: createdPage({ scope: 'office_shelf', projectId: null }) }, { status: 201 })
      }),
    )
    render(<OfficeShelfWorkspace canManage />)
    await openAdd()
    await userEvent.click(screen.getByTestId('files-new-page'))
    await waitFor(() => expect(openId()).toBe('page-1'))
    expect(route.asked).toEqual([{ scope: 'office_shelf', title: 'Untitled page', folderId: null }])
  })

  it.each([false, true])('is all a colleague adds to the office library, whose files and folders are kept by who manages it (phone: %s)', async (phone) => {
    media.phone = phone
    render(<OfficeShelfWorkspace canManage={false} />)
    expect(await openAdd()).toEqual(['files-new-page'])
    expect(screen.queryByTestId('project-upload-limits')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upload documents', hidden: true })).not.toBeInTheDocument()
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

describe('coming back from a page to the listing', () => {
  const page = { ...existing, id: 'page-1', filename: 'Untitled page.md', contentType: 'text/markdown', createdAt: '2026-06-01T09:00:00.000Z' }
  const names = () => screen.getAllByTestId('file-card').map((card) => card.textContent)
  const close = () => act(() => useFilePreviewStore.getState().close())
  let writing = (): void => undefined
  afterEach(() => {
    writing()
    writing = () => undefined
  })

  it('has the page just made on top under the title just typed, before the server has saved it', async () => {
    let save = (): void => undefined
    const saved = new Promise<void>((resolve) => (save = resolve))
    let isSaved = false
    server.use(
      http.get('/api/documents', () =>
        HttpResponse.json({ documents: [existing, ...(isSaved ? [{ ...page, displayName: 'Protokoll.md', editedAt: '2026-12-23T09:00:00.000Z' }] : route.asked.length > 0 ? [page] : [])], nextCursor: null, canManage: true })
      ),
    )
    render(project())
    await openAdd()
    await userEvent.click(screen.getByTestId('files-new-page'))
    await waitFor(() => expect(openId()).toBe('page-1'))
    writing = pageOpened('page-1', { flush: () => saved, typed: () => ({ title: 'Protokoll' }) })
    close()

    expect(names()[0]).toContain('Protokoll')
    expect(names()[1]).toContain('EG.pdf')
    isSaved = true
    save()
    await waitFor(() => expect(names()).toHaveLength(2))
    expect(names()[0]).toContain('Protokoll')
  })

  it('has a page renamed by its title under the new name at once', async () => {
    server.use(http.get('/api/documents', () => new Promise(() => undefined)))
    render(project({ initialFiles: [existing, page] }))
    await waitFor(() => expect(names()[1]).toContain('Untitled page'))
    act(() => useFilePreviewStore.getState().reveal(toFileItem(page), {}))
    writing = pageOpened('page-1', { flush: () => new Promise(() => undefined), typed: () => ({ title: 'Baubeschreibung' }) })
    close()
    expect(names()[0]).toContain('Baubeschreibung')
  })

  it('has no trace of a page made and left empty, which goes to the bin', async () => {
    const binned: unknown[] = []
    route = pageRoute({ id: 'page-empty' })
    server.use(
      route.handler,
      http.get('/api/documents', () => HttpResponse.json({ documents: [existing, ...(route.asked.length > 0 && !binned.includes('page-empty') ? [{ ...page, id: 'page-empty' }] : [])], nextCursor: null, canManage: true })),
      http.get('/api/documents/:id/page', () => HttpResponse.json({ page: createdPage({ id: 'page-empty' }) })),
      http.post('/api/documents/:id/bin', ({ params }) => {
        binned.push(params.id)
        return HttpResponse.json({ documentId: params.id, binEntryId: 'b-1', purgeAfter: '2027-01-23T09:00:00.000Z' })
      }),
    )
    render(project())
    await openAdd()
    await userEvent.click(screen.getByTestId('files-new-page'))
    await waitFor(() => expect(openId()).toBe('page-empty'))
    await waitFor(() => expect(names()).toHaveLength(2))
    close()
    expect(names()).toEqual([expect.stringContaining('EG.pdf')])
    await waitFor(() => expect(binned).toContain('page-empty'))
    await waitFor(() => expect(useNewPagesLeft.getState().leaving.has('page-empty')).toBe(false))
    expect(names()).toEqual([expect.stringContaining('EG.pdf')])
    expect(toast.success).not.toHaveBeenCalled()
  })
})

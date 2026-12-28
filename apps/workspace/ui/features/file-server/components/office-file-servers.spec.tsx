import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import userEvent from '@testing-library/user-event'
import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'

const api = vi.hoisted(() => ({
  listFileServers: vi.fn(),
  createServerCode: vi.fn(),
  disconnectFileServer: vi.fn(),
  listFoldersToLink: vi.fn(),
  linkServerFolders: vi.fn(),
  unlinkServerFolder: vi.fn(),
}))
const office = vi.hoisted(() => ({ changed: [] as (() => unknown)[] }))
const projects = vi.hoisted(() => ({ listProjects: vi.fn(), createProject: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)
vi.mock('@/adapters/api/projects-client', () => projects)
vi.mock('../hooks/use-office-events', () => ({ useOfficeEvents: (changed: () => unknown) => void office.changed.push(changed) }))
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'
import type { FolderLink } from '@/lib/file-server/folder-links'
import type { FileServersView } from '@/lib/file-server/wire'
import { ago, ARCHIVE_FOLDERS, folderToLink, MANY_FOLDERS, PROJECT_FOLDERS, PROJECTS, serverFixture, serversFixture, SHARED_FOLDERS } from '../fixtures'
import { OfficeFileServers } from './office-file-servers'

const linked = { folder: PROJECT_FOLDERS[0].folder, projectId: PROJECTS[0].id, projectName: PROJECTS[0].name }
const rowOf = (folder: string): HTMLElement => screen.getAllByTestId('file-server-folder').find((row) => row.dataset.folder === folder)!
const officeChanged = (): Promise<void> => act(async () => void (await Promise.all(office.changed.map((changed) => changed()))))

function show(view: FileServersView): void {
  api.listFileServers.mockResolvedValue(view)
  render(<OfficeFileServers initial={view} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  office.changed.length = 0
  projects.listProjects.mockResolvedValue(PROJECTS)
  projects.createProject.mockImplementation((name: string) => Promise.resolve({ id: `made-${name}`, name }))
  api.createServerCode.mockResolvedValue({ code: '7K3QD-M9XTB-4RWHZ-P2VCE', expiresAt: ago(-1) })
  api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) => Promise.resolve({ linked: links, failed: [] }))
  api.unlinkServerFolder.mockResolvedValue({ folders: [] })
  api.disconnectFileServer.mockResolvedValue(undefined)
  api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
    Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, complete: true, folders: path === '' ? SHARED_FOLDERS : path === 'Projekte' ? PROJECT_FOLDERS : path === 'Archiv' ? ARCHIVE_FOLDERS : [] })
  )
})
afterEach(() => vi.useRealTimers())

describe('before a server is connected', () => {
  it('offers one thing to do, and makes no code until somebody wants to connect', async () => {
    show(serversFixture())
    expect(screen.getByText(/^Your plans are on the office server/)).toBeVisible()
    expect(screen.queryByTestId('file-server-matching')).toBeNull()
    expect(api.createServerCode).not.toHaveBeenCalled()
  })

  it('is one download, with no code to carry over, and gives way to the folders once the server is there', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    const window = await screen.findByRole('dialog')
    expect(within(window).getByTestId('file-server-download')).toHaveAttribute('href', '/api/file-server/installer/windows')
    expect(within(window).getByTestId('file-server-waiting')).toHaveTextContent('Waiting for your server')
    expect(within(window).getByTestId('file-server-for-it')).toHaveTextContent('downloads.example.com')
    expect(api.createServerCode).not.toHaveBeenCalled()

    api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ connectedAt: ago(0) })))
    await officeChanged()
    expect(within(window).getByTestId('file-server-arrived')).toHaveTextContent('SRV-BUERO is connected')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3_000 })
    expect(screen.getByTestId('file-server-matching')).toHaveFocus()
  })

  it('has for every other server something to paste that holds the code and the address', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    await userEvent.click(await screen.findByTestId('file-server-other-way'))
    expect(await screen.findByText('7K3QD-M9XTB-4RWHZ-P2VCE')).toBeVisible()
    expect(screen.getByTestId('file-server-kind-windows')).toHaveFocus()
    await userEvent.click(screen.getByTestId('file-server-kind-linux'))
    expect(screen.getByText(/install-.*\.sh --code 7K3QD-M9XTB-4RWHZ-P2VCE --workspace http/)).toBeVisible()
    expect(screen.queryByTestId('file-server-download')).toBeNull()
    expect(api.createServerCode).toHaveBeenCalledOnce()
  })

  it('says one honest sentence when nothing can be downloaded, and does not wait for it', async () => {
    show({ servers: [], installers: [], containerImage: null })
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    expect(await screen.findByText('The program cannot be downloaded here yet.')).toBeVisible()
    expect(screen.queryByTestId('file-server-waiting')).toBeNull()
  })

  it('makes a code again when it failed, and by itself before one runs out', async () => {
    api.createServerCode.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ code: 'FIRST', expiresAt: ago(-1) })
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    await userEvent.click(await screen.findByTestId('file-server-other-way'))
    const again = await screen.findByRole('button', { name: /Try again|Retry/ })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    fireEvent.click(again)
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.getByText('FIRST')).toBeVisible()
    await act(() => vi.advanceTimersByTimeAsync(49 * 60_000))
    expect(screen.getByText('FIRST')).toBeVisible()
    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000))
    expect(screen.getByText('7K3QD-M9XTB-4RWHZ-P2VCE')).toBeVisible()
  })
})

describe('a connected server', () => {
  it('says that it answers, what it shares and how far the reading is', async () => {
    show(serversFixture(serverFixture()))
    const card = screen.getByTestId('file-server')
    expect(within(card).getByTestId('file-server-state')).toHaveTextContent('Connected')
    expect(within(card).getByTestId('file-server-reading')).toHaveTextContent('31,990 of 48,210 files read')
    expect(within(card).getByTestId('file-server-reading')).toHaveAttribute('title', expect.stringContaining('2,204'))
    expect(within(card).getByText(/^Projekte, Archiv/)).toBeVisible()
    expect(within(card).getByText(/0\.1\.0\.148/)).toBeVisible()
  })

  it('says since when it is away, and still shows what is linked', async () => {
    show(serversFixture(serverFixture({ connected: false, lastSeenAt: '2026-12-20T08:15:00Z', links: [linked] })))
    expect(screen.getByTestId('file-server-state')).toHaveTextContent(/since .*20/)
    expect(await screen.findByTestId('file-server-matching-away')).toBeVisible()
    expect(api.listFoldersToLink).not.toHaveBeenCalled()
    expect(screen.queryByTestId('file-server-link-bar')).toBeNull()
    await userEvent.click(screen.getByTestId('file-server-view-linked'))
    expect(screen.getByTestId('file-server-link')).toHaveTextContent('Wohnhaus Lindengasse')
  })

  it('is cut off only after a second yes', async () => {
    show(serversFixture(serverFixture({ links: [linked] })))
    await userEvent.click(screen.getByTestId('file-server-disconnect'))
    const window = await screen.findByRole('dialog')
    expect(api.disconnectFileServer).not.toHaveBeenCalled()
    api.listFileServers.mockResolvedValue(serversFixture())
    await userEvent.click(within(window).getByRole('button', { name: 'Disconnect' }))
    expect(api.disconnectFileServer).toHaveBeenCalledWith('server-1')
    expect(await screen.findByText(/^Your plans are on the office server/)).toBeVisible()
  })
})

describe('matching folders and projects', () => {
  it('has the likely projects chosen, and links them all with one press', async () => {
    show(serversFixture(serverFixture()))
    const all = await screen.findByTestId('file-server-link-all')
    await waitFor(() => expect(all).toHaveTextContent('Assign 5 folders'))
    expect(within(rowOf('Projekte/2024_017 Lindengasse')).getByTestId('file-server-project-choose')).toHaveTextContent('Wohnhaus Lindengasse')
    expect(within(rowOf('Projekte/2025_011 KIGA 1210')).getByTestId('file-server-project-choose')).toHaveTextContent('Choose project')
    const projectName = (id: string): string => PROJECTS.find((project) => project.id === id)!.name
    api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) => {
      api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ links: links.map((link) => ({ ...link, projectName: projectName(link.projectId) })) })))
      return Promise.resolve({ linked: links, failed: [] })
    })
    await userEvent.click(all)
    expect(await screen.findByTestId('file-server-ready')).toHaveTextContent('Wohnhaus Lindengasse is ready. 3 more projects too.')
    const ask = screen.getByTestId('file-server-first-question')
    expect(ask).toHaveFocus()
    expect(ask).toHaveAttribute('href', expect.stringMatching(/^\/app\/projects\/lindengasse\/chat\?new=1&ask=Which%20plans/))
    expect(api.linkServerFolders).toHaveBeenCalledOnce()
    const [server, links] = api.linkServerFolders.mock.calls[0]
    expect(server).toBe('server-1')
    expect(links).toHaveLength(5)
    expect(links).toContainEqual({ projectId: 'lindengasse', folder: 'Projekte/2024_017 Lindengasse' })
  })

  it('leaves one out and takes another project for one, before anything is linked', async () => {
    show(serversFixture(serverFixture()))
    await waitFor(() => expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('5'))
    await userEvent.click(within(rowOf('Projekte/2022_041 Lände')).getByTestId('file-server-folder-skip'))
    await userEvent.click(within(rowOf('Projekte/2025_011 KIGA 1210')).getByTestId('file-server-project-choose'))
    await userEvent.type(await screen.findByPlaceholderText('Search project'), 'stamm{Enter}')
    expect(within(rowOf('Projekte/2025_011 KIGA 1210')).getByTestId('file-server-project-choose')).toHaveTextContent('Kindergarten Stammersdorf')
    expect(api.linkServerFolders).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    await waitFor(() => expect(api.linkServerFolders).toHaveBeenCalledOnce())
    const links: FolderLink[] = api.linkServerFolders.mock.calls[0][1]
    expect(links).toHaveLength(5)
    expect(links).toContainEqual({ projectId: 'stammersdorf', folder: 'Projekte/2025_011 KIGA 1210' })
    expect(links.map(({ folder }) => folder)).not.toContain('Projekte/2022_041 Lände')
  })

  it('has the matched folders on top, then what was worked on last, and finds by project name', async () => {
    show(serversFixture(serverFixture()))
    await screen.findByTestId('file-server-link-all')
    const names = () => screen.getAllByTestId('file-server-folder').map((row) => row.dataset.folder)
    expect(names().slice(5)).toEqual(['Projekte/2025_011 KIGA 1210', 'Projekte/2021_002 Zubau Hietzing', 'Archiv/2009_013 Pfarrhof', 'Projekte/_Vorlagen'])
    expect(screen.queryByTestId('file-server-lately')).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: 'Search folders or projects' }), 'volksschule')
    expect(names()).toEqual(['Projekte/2023_009 VS Mühlgasse'])
  })

  it('makes a project of the folder’s name when nobody has one for it, once, and links it', async () => {
    projects.listProjects.mockResolvedValue([])
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, complete: true, folders: path === '' ? SHARED_FOLDERS.slice(0, 1) : [folderToLink('Projekte/2026_002 Musikschule'), folderToLink('Projekte/2026_004 EFH Hofer')] })
    )
    api.linkServerFolders.mockRejectedValueOnce(new Error('down'))
    show(serversFixture(serverFixture()))
    await userEvent.click(within(await screen.findByText('2026_002 Musikschule').then((name) => name.closest('li')!)).getByTestId('file-server-project-choose'))
    await userEvent.click(await screen.findByTestId('file-server-project-new'))
    expect(projects.createProject).not.toHaveBeenCalled()
    const all = screen.getByTestId('file-server-link-all')
    expect(all).toHaveTextContent('create 1 project')

    await userEvent.click(all)
    expect(await within(rowOf('Projekte/2026_002 Musikschule')).findByRole('alert')).toHaveTextContent('The folder could not be assigned.')
    expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('Assign 1 folder')
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await screen.findByTestId('file-server-ready')).toHaveTextContent('2026_002 Musikschule is ready.')
    expect(projects.createProject.mock.calls).toEqual([['2026_002 Musikschule']])
    expect(router.refresh, 'the list of projects beside it').toHaveBeenCalled()
    expect(api.linkServerFolders).toHaveBeenLastCalledWith('server-1', [{ projectId: 'made-2026_002 Musikschule', folder: 'Projekte/2026_002 Musikschule' }])
  })

  it('takes a project an earlier try made whose answer was lost, and says which could not be made', async () => {
    projects.createProject.mockRejectedValue(new Error('down'))
    show(serversFixture(serverFixture()))
    await userEvent.click(within(await waitFor(() => rowOf('Projekte/2021_002 Zubau Hietzing'))).getByTestId('file-server-project-choose'))
    await userEvent.click(await screen.findByTestId('file-server-project-new'))
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await within(rowOf('Projekte/2021_002 Zubau Hietzing')).findByRole('alert')).toHaveTextContent('The project could not be created.')
    expect(api.linkServerFolders.mock.calls[0][1]).toHaveLength(5)

    projects.listProjects.mockResolvedValue([...PROJECTS, { id: 'lost', name: '2021_002 Zubau Hietzing' }])
    api.linkServerFolders.mockClear()
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    await waitFor(() => expect(api.linkServerFolders.mock.calls[0][1]).toContainEqual({ projectId: 'lost', folder: 'Projekte/2021_002 Zubau Hietzing' }))
    expect(projects.createProject).toHaveBeenCalledOnce()
  })

  it('offers projects for exactly the folders that were worked on lately, and takes that back', async () => {
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, complete: true, folders: path === '' ? SHARED_FOLDERS.slice(0, 1) : MANY_FOLDERS })
    )
    show(serversFixture(serverFixture()))
    expect(await screen.findByTestId('file-server-lately')).toHaveTextContent('9 folders were worked on in the last three months.')
    await userEvent.click(screen.getByTestId('file-server-offer'))
    expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('Assign 12 folders, create 9 projects')
    expect(within(rowOf('Projekte/Buchhaltung')).getByTestId('file-server-project-choose')).toHaveTextContent('Choose project')
    expect(projects.createProject).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('file-server-offer'))
    expect(screen.getByTestId('file-server-link-all')).not.toHaveTextContent('create')
  })

  it('keeps the choice of a folder that could not be linked, and says which', async () => {
    const refused = ({ projectId }: FolderLink): boolean => projectId === 'muehlgasse'
    api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) =>
      Promise.resolve({ linked: links.filter((link) => !refused(link)), failed: links.filter(refused).map((link) => ({ ...link, reason: 'folder_gone' })) })
    )
    show(serversFixture(serverFixture()))
    await waitFor(() => expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('5'))
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await within(rowOf('Projekte/2023_009 VS Mühlgasse')).findByRole('alert')).toBeVisible()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('keeps every choice when the whole request fails', async () => {
    api.linkServerFolders.mockRejectedValue(new Error('down'))
    show(serversFixture(serverFixture()))
    await waitFor(() => expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('5'))
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await within(rowOf('Projekte/2023_009 VS Mühlgasse')).findByRole('alert')).toBeVisible()
    expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('5')
    expect(screen.queryByTestId('file-server-ready')).toBeNull()
  })
})

describe('when the servers cannot be read', () => {
  it('says so and tries again', async () => {
    api.listFileServers.mockRejectedValueOnce(new Error('down'))
    render(<OfficeFileServers />)
    expect(await screen.findByText('The office server could not be loaded')).toBeVisible()
    api.listFileServers.mockResolvedValue(serversFixture())
    await userEvent.click(screen.getByRole('button', { name: /Try again|Retry/ }))
    expect(await screen.findByText(/^Your plans are on the office server/)).toBeVisible()
  })
})

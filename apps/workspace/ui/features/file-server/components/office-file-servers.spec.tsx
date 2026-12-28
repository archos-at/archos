import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor, within } from '@/test-utils'

const api = vi.hoisted(() => ({
  listFileServers: vi.fn(),
  createServerCode: vi.fn(),
  disconnectFileServer: vi.fn(),
  listFoldersToLink: vi.fn(),
  linkServerFolders: vi.fn(),
  unlinkServerFolder: vi.fn(),
}))
const office = vi.hoisted(() => ({ changed: [] as (() => unknown)[] }))
const listProjects = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/file-server-client', () => api)
vi.mock('@/adapters/api/projects-client', () => ({ listProjects }))
vi.mock('../hooks/use-office-events', () => ({ useOfficeEvents: (changed: () => unknown) => void office.changed.push(changed) }))
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'
import type { FolderLink } from '@/lib/file-server/folder-links'
import type { FileServersView } from '@/lib/file-server/wire'
import { ago, ARCHIVE_FOLDERS, PROJECT_FOLDERS, PROJECTS, serverFixture, serversFixture, SHARED_FOLDERS } from '../fixtures'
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
  listProjects.mockResolvedValue(PROJECTS)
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
    expect(screen.getByText('No file server connected yet')).toBeVisible()
    expect(screen.queryByTestId('file-server-matching')).toBeNull()
    expect(api.createServerCode).not.toHaveBeenCalled()
  })

  it('shows the download, the code and how long it holds, and turns by itself once the server is there', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    const window = await screen.findByRole('dialog')
    expect(await within(window).findByText('7K3QD-M9XTB-4RWHZ-P2VCE')).toBeVisible()
    expect(within(window).getByText(/^Valid until/)).toBeVisible()
    expect(within(window).getByTestId('file-server-waiting')).toHaveTextContent('Waiting for your server')

    await userEvent.click(within(window).getByTestId('file-server-kind-windows'))
    expect(within(window).getByTestId('file-server-download')).toHaveAttribute('href', '/api/file-server/installer/windows')

    api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ connectedAt: ago(0) })))
    await officeChanged()
    expect(await within(window).findByText('SRV-BUERO is connected')).toBeVisible()
    expect(within(window).getByTestId('file-server-match')).toHaveFocus()

    await userEvent.click(within(window).getByTestId('file-server-match'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByTestId('file-server-matching')).toHaveFocus()
  })

  it('says so when a system has no download yet, and when no code could be made', async () => {
    api.createServerCode.mockRejectedValueOnce(new Error('down'))
    show({ servers: [], installers: serversFixture().installers.slice(0, 1) })
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    await userEvent.click(await screen.findByTestId('file-server-kind-nas'))
    expect(screen.getByTestId('file-server-not-offered')).toBeVisible()
    await userEvent.click(await screen.findByRole('button', { name: /Try again|Retry/ }))
    expect(await screen.findByText('7K3QD-M9XTB-4RWHZ-P2VCE')).toBeVisible()
  })

  it('leaves an expired code behind only when asked for a new one', async () => {
    api.createServerCode.mockResolvedValueOnce({ code: 'OLD-CODE', expiresAt: ago(1) })
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    const expired = await screen.findByTestId('file-server-code-expired')
    expect(screen.queryByText('OLD-CODE')).toBeNull()
    await userEvent.click(within(expired).getByRole('button'))
    expect(await screen.findByText('7K3QD-M9XTB-4RWHZ-P2VCE')).toBeVisible()
  })
})

describe('a connected server', () => {
  it('says that it answers, what it shares and how far the reading is', async () => {
    show(serversFixture(serverFixture()))
    const card = screen.getByTestId('file-server')
    expect(within(card).getByTestId('file-server-state')).toHaveTextContent('Connected')
    expect(within(card).getByTestId('file-server-reading')).toHaveTextContent('31,990 of 48,210 files read')
    expect(within(card).getByTestId('file-server-reading')).toHaveTextContent('2,204')
    expect(within(card).getByText('Projekte')).toBeVisible()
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
    expect(await screen.findByText('No file server connected yet')).toBeVisible()
  })
})

describe('matching folders and projects', () => {
  it('has the likely projects chosen, and links them all with one press', async () => {
    show(serversFixture(serverFixture()))
    const all = await screen.findByTestId('file-server-link-all')
    await waitFor(() => expect(all).toHaveTextContent('Link 5 folders'))
    expect(within(rowOf('Projekte/2024_017 Lindengasse')).getByTestId('file-server-project-choose')).toHaveTextContent('Wohnhaus Lindengasse')
    expect(within(rowOf('Projekte/2025_011 KIGA 1210')).getByTestId('file-server-project-choose')).toHaveTextContent('Choose project')
    await userEvent.click(all)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('5 folders linked.'))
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

  it('shows only the folders without a suggestion, and finds by project name', async () => {
    show(serversFixture(serverFixture()))
    await screen.findByTestId('file-server-link-all')
    await userEvent.click(screen.getByTestId('file-server-view-unmatched'))
    expect(screen.getAllByTestId('file-server-folder').map((row) => row.dataset.folder)).toEqual(['Projekte/2025_011 KIGA 1210', 'Projekte/2021_002 Zubau Hietzing', 'Projekte/_Vorlagen', 'Archiv/2009_013 Pfarrhof'])
    await userEvent.click(screen.getByTestId('file-server-view-open'))
    await userEvent.type(screen.getByRole('textbox', { name: 'Search folders or projects' }), 'volksschule')
    expect(screen.getAllByTestId('file-server-folder').map((row) => row.dataset.folder)).toEqual(['Projekte/2023_009 VS Mühlgasse'])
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
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('sends an office without projects to make one', async () => {
    listProjects.mockResolvedValue([])
    show(serversFixture(serverFixture()))
    expect(await screen.findByTestId('file-server-no-projects')).toBeVisible()
  })
})

describe('when the servers cannot be read', () => {
  it('says so and tries again', async () => {
    api.listFileServers.mockRejectedValueOnce(new Error('down'))
    render(<OfficeFileServers />)
    expect(await screen.findByText('The file servers could not be loaded')).toBeVisible()
    api.listFileServers.mockResolvedValue(serversFixture())
    await userEvent.click(screen.getByRole('button', { name: /Try again|Retry/ }))
    expect(await screen.findByText('No file server connected yet')).toBeVisible()
  })
})

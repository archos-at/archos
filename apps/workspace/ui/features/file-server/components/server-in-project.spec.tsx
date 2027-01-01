import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { act, render, screen, waitFor, within } from '@/test-utils'

const api = vi.hoisted(() => ({
  askForServerFolder: vi.fn(),
  listFileServers: vi.fn(),
  listFoldersToLink: vi.fn(),
  listLinkedFolders: vi.fn(),
  linkServerFolder: vi.fn(),
  unlinkServerFolder: vi.fn(),
  listServerFiles: vi.fn(),
  fileIntoProject: vi.fn(),
  findServerFile: vi.fn(),
  readServerFileText: vi.fn(),
  copyOfServerFile: vi.fn(),
  askFilingPlace: vi.fn(),
  askKeepPlan: vi.fn(),
  listKeepRuns: vi.fn(),
  startKeepRun: vi.fn(),
  readKeepRun: vi.fn(),
  continueKeepRun: vi.fn(),
  stopKeepRun: vi.fn(),
  forgetKeepRun: vi.fn(),
}))
const bin = vi.hoisted(() => ({ startDocumentBinRun: vi.fn(), fetchDocumentBinRun: vi.fn() }))
vi.mock('@/lib/projects/document-bin-runs/client', () => bin)
const nav = vi.hoisted(() => ({ pathname: '', search: '', push: vi.fn(), replace: vi.fn() }))
const downloadFetched = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/file-server-client', () => ({ ...api, serverFileHref: (project: string, path: string) => `/api/projects/${project}/server-files/content?path=${encodeURIComponent(path)}`, serverFileShownHref: (project: string, path: string) => `/api/projects/${project}/server-files/content?path=${encodeURIComponent(path)}&viewer=1` }))
const members = vi.hoisted(() => ({ listPeopleWithAccess: vi.fn() }))
vi.mock('@/adapters/api/project-members-client', () => members)
const office = vi.hoisted(() => ({ changed: (): unknown => undefined }))
vi.mock('../hooks/use-office-events', () => ({ useOfficeEvents: (changed: () => unknown) => void (office.changed = changed) }))
vi.mock('next/navigation', () => ({ useRouter: () => nav, usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }))
vi.mock('next/link', () => ({ default: ({ replace: _, ...props }: ComponentProps<'a'> & { replace?: boolean }) => <a {...props} /> }))
vi.mock('@/features/knowledge/file-preview', () => ({
  PdfViewerDialog: ({ open, fileName, src, headerActions, onOpenChange }: ComponentProps<typeof PdfViewerDialog>) =>
    open && (
      <div role="dialog" aria-label={fileName} data-src={src}>
        {headerActions}
        <button onClick={() => onOpenChange(false)}>Close</button>
      </div>
    ),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn(() => 'progress'), dismiss: vi.fn(), getToasts: () => [] } }))
vi.mock('@/lib/browser-download', async (original) => ({ ...(await original<object>()), downloadFetched }))

import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { HIGHLIGHT_PARAM } from '@/lib/documents/highlight-param'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import type { KeptFile, LinkedFolder } from '@/lib/file-server/wire'
import { serverHref } from '@/shared/navigation/server-href'
import { ARCHIVE_FOLDERS, copyRun, folderToLink, linkedFolder, listing, PLANS, PLANS_PARTLY_FILED, PROJECT_FOLDERS, serverFixture, serversFixture, SHARED_FOLDERS } from '../fixtures'
import type { PdfViewerDialog } from '@/features/knowledge/file-preview'
import { useLinkedFolders } from '../hooks/use-linked-folders'
import { forgetLikelyFolders } from '../hooks/use-likely-folder'
import { forgetCopyRuns } from '../lib/copy-runs'
import { forgetListings } from '../lib/listings'
import type { ServerPlace } from '../lib/place'
import { FoundOnServer } from './found-on-server'
import { LinkedFolders } from './linked-folders'
import { ServerFolderPage } from './server-folder-page'

const PROJECT = 'lindengasse'
const PLACE: ServerPlace = { folders: [linkedFolder()], mayLink: false, mayKeep: true, serverName: null, mayConnect: false, request: null, askedBy: [] }
const ADMIN: ServerPlace = { ...PLACE, mayLink: true, serverName: 'SRV-BUERO' }
const AT = '/server/2024_017 Lindengasse/02 Pläne'
const EG = `${AT}/EP_Grundriss_EG_1-100_Index-C.pdf`

function Linked({ place }: { place: ServerPlace }) {
  return <LinkedFolders projectId={PROJECT} projectName="Wohnhaus Lindengasse" place={place} now={useLinkedFolders(PROJECT, place)} />
}
const files = (place: ServerPlace) => {
  api.listLinkedFolders.mockResolvedValue({ folders: place.folders })
  return render(<Linked place={place} />)
}
const browse = (path: string, { folders = PLACE.folders, mayKeep = true }: { folders?: readonly LinkedFolder[]; mayKeep?: boolean } = {}) => {
  nav.pathname = serverHref(PROJECT, path)
  api.listLinkedFolders.mockResolvedValue({ folders })
  return render(
    <ProjectSectionFrame projectId={PROJECT} projectName="Wohnhaus Lindengasse" decisions>
      <ServerFolderPage projectId={PROJECT} place={{ ...PLACE, folders, mayKeep }} />
    </ProjectSectionFrame>
  )
}
const rowOf = (path: string): HTMLElement => screen.getByTestId('server-entries').querySelector<HTMLElement>(`[data-path="${path}"]`)!
const chooses = async (row: HTMLElement, name: string): Promise<void> => {
  await userEvent.click(within(row).getByTestId('server-file-menu'))
  await userEvent.click(await screen.findByRole('menuitem', { name }))
}
const kept = (path: string, more: Partial<KeptFile> = {}): KeptFile => ({ path, name: path.split('/').at(-1)!, status: 'kept', documentId: 'document-1', ...more })

beforeEach(() => {
  vi.clearAllMocks()
  members.listPeopleWithAccess.mockResolvedValue([{ userId: 'anna', name: 'Anna' }])
  window.localStorage.clear()
  forgetListings()
  forgetLikelyFolders()
  forgetCopyRuns()
  api.listKeepRuns.mockResolvedValue({ runs: [] })
  nav.search = ''
  api.listFileServers.mockResolvedValue(serversFixture())
  api.findServerFile.mockResolvedValue(null)
  api.copyOfServerFile.mockResolvedValue(null)
  api.listServerFiles.mockResolvedValue(listing(PLANS))
  downloadFetched.mockResolvedValue({ saved: true })
  api.askFilingPlace.mockResolvedValue({ folderId: 'f-plans', path: '02 Pläne', isNew: false })
})

describe('among the project’s files', () => {
  it('shows a member the linked folder and nothing to change', () => {
    files(PLACE)
    const folder = screen.getByTestId('server-folder')
    expect(within(folder).getByRole('link', { name: 'Open folder 2024_017 Lindengasse' })).toHaveAttribute('href', '/app/projects/lindengasse/files/server/2024_017%20Lindengasse')
    expect(screen.queryByTestId('server-folder-menu')).toBeNull()
    expect(screen.queryByTestId('server-folder-link-more')).toBeNull()
  })

  it('says nothing to a member where nothing is linked', () => {
    const { container } = files({ ...PLACE, folders: [] })
    expect(container).toBeEmptyDOMElement()
  })

  it('lets a member ask an administrator, once, and keeps saying that they were asked', async () => {
    api.askForServerFolder.mockResolvedValue({ asked: true, askedOf: ['Anna Weber', 'Karl Lang'] })
    const { unmount } = files({ ...PLACE, folders: [], request: { asked: false, askedOf: ['Anna Weber', 'Karl Lang'] } })
    expect(await screen.findByText(/Anna Weber or Karl Lang can assign the folder/)).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Ask for the folder' }))
    expect(api.askForServerFolder).toHaveBeenCalledExactlyOnceWith(PROJECT)
    expect(await screen.findByText(/^Asked: Anna Weber and Karl Lang\./)).toBeVisible()
    expect(screen.queryByTestId('server-folder-ask')).toBeNull()
    unmount()
    files({ ...PLACE, folders: [], request: { asked: true, askedOf: [] } })
    expect(await screen.findByText(/^An administrator has been asked/)).toBeVisible()
  })

  it('says why nobody could be asked', async () => {
    api.askForServerFolder.mockRejectedValue(new ApiRequestError('nobody', 409, 'nobody_to_ask'))
    files({ ...PLACE, folders: [], request: { asked: false, askedOf: ['Anna Weber', 'Karl Lang'] } })
    await userEvent.click(await screen.findByTestId('server-folder-ask'))
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^No administrator of the office is in this project/))
    expect(screen.getByTestId('server-folder-ask')).toBeVisible()
  })

  it('offers an administrator one line, which stays away once dismissed', async () => {
    const { unmount } = files({ ...ADMIN, folders: [] })
    expect(await screen.findByTestId('server-folder-offer')).toHaveTextContent('SRV-BUERO')
    await userEvent.click(screen.getByTestId('server-folder-offer-dismiss'))
    expect(screen.queryByTestId('server-folder-offer')).toBeNull()
    unmount()
    files({ ...ADMIN, folders: [] })
    expect(screen.queryByTestId('server-folder-offer')).toBeNull()
  })

  it('offers an office without a server to connect one, and asks once for all projects', async () => {
    const { unmount } = files({ ...ADMIN, folders: [], serverName: null, mayConnect: true })
    expect(await screen.findByTestId('server-connect-offer')).toHaveAttribute('href', '/app/organization/file-server')
    await userEvent.click(screen.getByTestId('server-folder-offer-dismiss'))
    unmount()
    render(<LinkedFolders projectId="another" projectName="Volksschule Mühlgasse" place={{ ...ADMIN, folders: [], serverName: null, mayConnect: true }} now={{ folders: [], replace: vi.fn() }} />)
    expect(screen.queryByTestId('server-folder-offer')).toBeNull()
  })

  it.each([
    [{ connected: false, awaySince: '2026-12-20T08:15:00Z' }, 'Server not reachable just now'],
    [{ connected: false, awaySince: '2026-12-20T08:15:00Z', signedOff: true }, 'Server disconnected'],
    [{ problem: 'unreachable' as const }, '2024_017 Lindengasse is not reachable at the moment.'],
    [{ problem: 'not_shared' as const }, 'no longer shared'],
  ])('says on the folder what keeps it away', (trouble, words) => {
    files({ ...PLACE, folders: [linkedFolder(trouble)] })
    expect(within(screen.getByTestId('server-folder')).getByText(words)).toBeVisible()
  })

  const onServer = (projekte = PROJECT_FOLDERS) => {
    api.listFileServers.mockResolvedValue(serversFixture(serverFixture()))
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: [], complete: true, folders: path === '' ? SHARED_FOLDERS : path === 'Projekte' ? projekte : ARCHIVE_FOLDERS })
    )
  }

  it('asks about the folder that may fit, and says who waits for it even where the offer was put away', async () => {
    onServer(PROJECT_FOLDERS.map((folder) => ({ ...folder, likely: folder.likely.map((one) => ({ ...one, score: 0.6, sure: false })) })))
    const { unmount } = files({ ...ADMIN, folders: [] })
    expect(await screen.findByTestId('server-folder-offer')).toHaveTextContent('Is “2024_017 Lindengasse” on SRV-BUERO the folder of this project?')
    await userEvent.click(screen.getByTestId('server-folder-offer-dismiss'))
    unmount()
    files({ ...ADMIN, folders: [], askedBy: ['Lukas Steiner', 'Mira Hofer'] })
    expect(await screen.findByTestId('server-folder-offer')).toHaveTextContent('Lukas Steiner and one more person are waiting for the server folder. Is it “2024_017 Lindengasse”?')
  })

  const lookInside = async (): Promise<HTMLElement> => {
    await userEvent.click(await screen.findByRole('button', { name: 'Look at the folder' }))
    return screen.findByRole('dialog')
  }

  it('shows the files of the folder that fits and who will see them, links it from there, and takes that back', async () => {
    onServer()
    members.listPeopleWithAccess.mockResolvedValue([{ userId: 'a', name: 'Anna' }, { userId: 'c', name: 'Clara' }])
    api.linkServerFolder.mockResolvedValue({ folders: [linkedFolder()] })
    api.unlinkServerFolder.mockResolvedValue({ folders: [] })
    files({ ...ADMIN, folders: [], askedBy: ['Clara'] })
    expect(await screen.findByTestId('server-folder-offer')).toHaveTextContent('Clara is waiting for the server folder. Is it “2024_017 Lindengasse”?')
    const inside = folderToLink('Projekte/2024_017 Lindengasse/01 Grundlagen', { modified: '2026-12-01T08:00:00.000Z' })
    api.listFoldersToLink.mockImplementation((_server: string, path: string) => Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: ['Lageplan.pdf', 'Raumprogramm.docx'], complete: true, folders: [inside] }))
    const window = await lookInside()
    expect(window).toHaveTextContent('Then Anna and Clara can look into it.')
    expect(await within(window).findByTestId('server-folder-files')).toHaveTextContent('Lageplan.pdfRaumprogramm.docx')
    expect(within(window).queryByTestId('server-folder-link-take'), 'only the folder that is looked into').toBeNull()
    expect(within(window).queryByTestId('server-folder-latest'), 'all of it, not the latest').toBeNull()
    await userEvent.click(within(window).getByTestId('server-folder-link-here'))
    expect(api.linkServerFolder).toHaveBeenCalledExactlyOnceWith(PROJECT, { serverId: 'server-1', folder: 'Projekte/2024_017 Lindengasse' })
    expect(await screen.findByTestId('server-folder')).toBeVisible()
    const [said, options] = vi.mocked(toast.success).mock.calls.at(-1) as unknown as [string, { action: { label: string; onClick: () => void } }]
    expect(said).toContain('Clara gets a message.')
    expect(options.action.label).toBe('Undo')
    act(() => options.action.onClick())
    await waitFor(() => expect(screen.queryByTestId('server-folder')).toBeNull())
    expect(api.unlinkServerFolder).toHaveBeenCalledExactlyOnceWith(PROJECT, { serverId: 'server-1', folder: 'Projekte/2024_017 Lindengasse' })
  })

  it('asks before the folder that fits opens those of other projects', async () => {
    onServer()
    api.linkServerFolder.mockRejectedValueOnce(new ApiRequestError('no', 409, 'holds_projects', { folders: 12, files: null, names: ['2025-02 Schulzubau'] })).mockResolvedValue({ folders: [linkedFolder()] })
    files({ ...ADMIN, folders: [] })
    await userEvent.click(within(await lookInside()).getByTestId('server-folder-link-here'))
    const question = await screen.findByTestId('server-folder-whole')
    expect(question).toHaveTextContent('could then read every file in it, those of the other projects too.')
    expect(toast.error).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('server-folder-whole-confirm'))
    await waitFor(() => expect(screen.queryByTestId('server-folder-offer')).toBeNull())
    expect(api.linkServerFolder.mock.calls.map(([, { confirmed }]) => confirmed)).toEqual([undefined, true])
  })

  it('names none that another project has, or where two fit as well', async () => {
    const [fits] = PROJECT_FOLDERS
    onServer([{ ...fits, linkedTo: [{ projectId: 'other', projectName: 'Other' }] }, { ...fits, folder: 'Projekte/A' }, { ...fits, folder: 'Projekte/B' }])
    files({ ...ADMIN, folders: [] })
    expect(await screen.findByTestId('server-folder-offer')).toHaveTextContent('Which folder on SRV-BUERO belongs to this project?')
    expect(screen.queryByText('Look at the folder')).toBeNull()
  })

  it('asks the server nothing for a member', () => {
    files({ ...PLACE, folders: [] })
    expect(api.listFileServers).not.toHaveBeenCalled()
  })

  it('goes back from the folder that fits to all others, with that one first', async () => {
    api.listFileServers.mockResolvedValue(serversFixture(serverFixture()))
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: [], complete: true, folders: path === '' ? SHARED_FOLDERS : path === 'Projekte' ? PROJECT_FOLDERS : ARCHIVE_FOLDERS })
    )
    api.linkServerFolder.mockResolvedValue({ folders: [linkedFolder()] })
    files({ ...ADMIN, folders: [] })
    await userEvent.click(await screen.findByTestId('server-folder-link'))
    const window = await screen.findByRole('dialog')
    expect(window).toHaveTextContent('Then Anna can look into it.')
    await userEvent.click(await within(window).findByRole('button', { name: 'All folders' }))
    const likely = await within(window).findByTestId('server-folder-likely')
    await userEvent.click(within(likely).getAllByTestId('server-folder-link-take')[0])
    expect(api.linkServerFolder).toHaveBeenCalledWith(PROJECT, { serverId: 'server-1', folder: 'Projekte/2024_017 Lindengasse' })
    expect(await screen.findByTestId('server-folder')).toHaveTextContent('2024_017 Lindengasse')
  })

  it('says that a folder was not found, still opens it, and lets an administrator show where it is now', async () => {
    const lost = linkedFolder({ problem: 'missing' })
    const { unmount } = files({ ...PLACE, folders: [lost] })
    expect(screen.getByTestId('server-folder')).toHaveTextContent('not found on the server any more')
    expect(screen.getByRole('link', { name: 'Open folder 2024_017 Lindengasse' })).toBeVisible()
    expect(screen.queryByTestId('server-folder-find')).toBeNull()
    unmount()

    api.listFileServers.mockResolvedValue(serversFixture(serverFixture()))
    api.listFoldersToLink.mockImplementation((_server: string, path: string) => Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, folders: path === '' ? SHARED_FOLDERS : path === 'Projekte' ? PROJECT_FOLDERS : ARCHIVE_FOLDERS, missing: [], files: [], complete: true }))
    api.linkServerFolder.mockResolvedValue({ folders: [linkedFolder({ folder: PROJECT_FOLDERS[1].folder })] })
    files({ ...ADMIN, folders: [lost] })
    await userEvent.click(screen.getByTestId('server-folder-find'))
    expect(await screen.findByRole('dialog', { name: 'Where is “2024_017 Lindengasse” now?' })).toBeVisible()
    await userEvent.click(await screen.findByRole('button', { name: /2023_009 VS Mühlgasse/ }))
    await userEvent.click(await screen.findByTestId('server-folder-link-here'))
    await waitFor(() => expect(api.linkServerFolder).toHaveBeenCalled())
    expect(api.linkServerFolder.mock.calls[0][1]).toMatchObject({ replaces: lost.folder })
  })

  it('shows what a folder is called on the server where that is not its name here', () => {
    files({ ...PLACE, folders: [linkedFolder({ folder: 'Projekte/2024_017 Lindengasse 12' })] })
    expect(screen.getByTestId('server-folder')).toHaveTextContent('now “2024_017 Lindengasse 12” on the server')
  })

  it('unlinks after a second yes', async () => {
    api.unlinkServerFolder.mockResolvedValue({ folders: [] })
    files(ADMIN)
    await userEvent.click(screen.getByTestId('server-folder-menu'))
    await userEvent.click(await screen.findByTestId('server-folder-unlink'))
    expect(api.unlinkServerFolder).not.toHaveBeenCalled()
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Take out of the project' }))
    expect(api.unlinkServerFolder).toHaveBeenCalledWith(PROJECT, { serverId: 'server-1', folder: 'Projekte/2024_017 Lindengasse' })
    await waitFor(() => expect(screen.queryByTestId('server-folder')).toBeNull())
  })
})

describe('in a folder of the server', () => {
  it('lists what lies there and goes on into folders', async () => {
    browse(AT)
    await screen.findByTestId('server-entries')
    api.listServerFiles.mockResolvedValue(listing([]))
    await userEvent.click(screen.getByRole('link', { name: 'Open folder _alt' }))
    expect(await screen.findByTestId('server-folder-empty')).toBeVisible()
    expect(api.listServerFiles).toHaveBeenLastCalledWith(PROJECT, expect.objectContaining({ path: `${AT}/_alt` }), expect.anything())
    expect(window.location.pathname).toBe(serverHref(PROJECT, `${AT}/_alt`))
  })

  it('opens a plan over the list, leads the address to it, and steps on to the next', async () => {
    browse(AT)
    const entry = await screen.findByRole('link', { name: 'Open EP_Grundriss_EG_1-100_Index-C.pdf' })
    expect(entry).toHaveAttribute('href', serverHref(PROJECT, EG))
    await userEvent.click(entry)
    const viewer = await screen.findByRole('dialog', { name: 'EP_Grundriss_EG_1-100_Index-C.pdf' })
    expect(viewer.dataset.src).toContain(encodeURIComponent(EG))
    expect(window.location.pathname).toBe(serverHref(PROJECT, EG))
    expect(within(viewer).getByTestId('server-viewer-keep')).toBeVisible()
    await userEvent.click(within(viewer).getByTestId('document-view-next'))
    expect(await screen.findByRole('dialog', { name: 'EP_Grundriss_OG1_1-100_Index-C.pdf' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(window.location.pathname).toBe(serverHref(PROJECT, AT))
  })

  it('opens a plan with the space bar', async () => {
    browse(AT)
    const entry = await screen.findByRole('link', { name: 'Open EP_Grundriss_EG_1-100_Index-C.pdf' })
    entry.focus()
    await userEvent.keyboard(' ')
    expect(await screen.findByRole('dialog')).toBeVisible()
  })

  it('downloads what only another program opens', async () => {
    browse(AT)
    await userEvent.click(await screen.findByRole('link', { name: 'Download Lindengasse_Einreichung.dwg' }))
    expect(downloadFetched).toHaveBeenCalledWith(expect.stringContaining('/server-files/content'), 'Lindengasse_Einreichung.dwg')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('reads a file for another program where it lies, without a copy or a download', async () => {
    const note = `${AT}/Besprechung.docx`
    api.listServerFiles.mockResolvedValue(listing([{ path: note, kind: 'file', size: 1, modified: '2026-12-01T08:00:00Z' }]))
    api.readServerFileText.mockResolvedValue({ text: 'Zweiter Fluchtweg aus dem Turnsaal', cut: false })
    browse(AT)
    await userEvent.click(await screen.findByRole('link', { name: 'Open Besprechung.docx' }))
    expect(await within(await screen.findByTestId('server-program-file')).findByTestId('server-file-text')).toHaveTextContent('Zweiter Fluchtweg aus dem Turnsaal')
    expect(api.readServerFileText).toHaveBeenCalledWith(PROJECT, note, expect.anything())
    expect(downloadFetched).not.toHaveBeenCalled()
  })

  it('leads back to the document a file was opened from when it is closed', async () => {
    nav.search = 'seenFrom=d7'
    browse(EG)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }))
    expect(nav.replace).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/lindengasse\/files\?.*d7/))
  })

  it('shows the file an address names, also one far down the list', async () => {
    const far = `${AT}/zz.pdf`
    api.findServerFile.mockResolvedValue({ path: far, kind: 'file', size: 1, modified: '2026-12-01T08:00:00Z', in_project: { document_id: 'd9', newer: false } })
    browse(far)
    const viewer = await screen.findByRole('dialog', { name: 'zz.pdf' })
    expect(await within(viewer).findByTestId('server-viewer-in-project')).toHaveAttribute('href', expect.stringContaining('d9'))
    expect(api.listServerFiles).toHaveBeenCalledWith(PROJECT, expect.objectContaining({ path: AT }), expect.anything())
  })

  it('shows what a link quoted from a file that another program opens, and the ways to it', async () => {
    nav.search = `${HIGHLIGHT_PARAM}=Attika auf 12,40`
    browse(`${AT}/Lindengasse_Einreichung.dwg`)
    const file = await screen.findByTestId('server-program-file')
    expect(within(file).getByTestId('server-program-file-passage')).toHaveTextContent('Attika auf 12,40')
    expect(await within(file).findByTestId('server-viewer-keep')).toBeVisible()
    await userEvent.click(within(file).getByRole('button', { name: 'Download' }))
    expect(downloadFetched).toHaveBeenCalledWith(expect.stringContaining('/server-files/content'), 'Lindengasse_Einreichung.dwg')
  })

  it('says that a file left the place a link names, and leads to where it lies now and to the copy', async () => {
    const now = { path: '/server/2024_017 Lindengasse/05 Alt/Grundriss.pdf', kind: 'file' as const, size: 1, modified: '2026-12-01T08:00:00Z' }
    api.copyOfServerFile.mockResolvedValue('document-9')
    api.listServerFiles.mockImplementation((_project: string, { nameContains }: { nameContains?: string }) => Promise.resolve(nameContains ? listing([now, { ...now, path: `${AT}/Grundriss.pdf.bak` }]) : listing(PLANS)))
    browse(`${AT}/Grundriss.pdf`)
    const left = await screen.findByTestId('server-file-elsewhere')
    expect(await within(left).findByRole('link', { name: /05 Alt/ })).toHaveAttribute('href', serverHref(PROJECT, now.path))
    expect(within(left).getByRole('link', { name: 'Open the copy in the project' })).toHaveAttribute('href', expect.stringContaining('document-9'))
    expect(within(left).getAllByRole('link')).toHaveLength(2)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says so when no file of that name lies anywhere else', async () => {
    api.listServerFiles.mockImplementation((_project: string, { nameContains }: { nameContains?: string }) => Promise.resolve(listing(nameContains ? [] : PLANS)))
    browse(`${AT}/Grundriss.pdf`)
    expect(await screen.findByText('The other folders of the project have no file of this name either.')).toBeVisible()
  })

  it('says who has what: in the project, and where the server has a newer state', async () => {
    api.listServerFiles.mockResolvedValue(listing(PLANS_PARTLY_FILED))
    const newer = PLANS_PARTLY_FILED[3].path
    api.fileIntoProject.mockResolvedValue({ files: [kept(newer, { status: 'new_version', documentId: 'document-3' })] })
    browse(AT)
    await screen.findByTestId('server-entries')
    expect(within(rowOf(EG)).getByTestId('server-file-in-project')).toHaveAttribute('href', expect.stringContaining('document-1'))
    await userEvent.click(within(rowOf(newer)).getByTestId('server-file-keep-newer'))
    expect(api.fileIntoProject).toHaveBeenCalledWith(PROJECT, { paths: [newer], sameName: 'ask' })
    expect(await within(rowOf(newer)).findByTestId('server-file-in-project')).toBeVisible()
  })

  it('shows a folder it has seen at once, while it reads it again', async () => {
    const first = browse(AT)
    await screen.findByTestId('server-entries')
    first.unmount()
    api.listServerFiles.mockReturnValue(new Promise(() => undefined))
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    try {
      browse(AT)
      expect(screen.getByTestId('server-entries')).toBeVisible()
      expect(api.listServerFiles).toHaveBeenCalledTimes(2)
    } finally {
      clock.mockRestore()
    }
  })

  it('does not ask twice for a folder read this very moment', async () => {
    const first = browse(AT)
    await screen.findByTestId('server-entries')
    first.unmount()
    browse(AT)
    expect(screen.getByTestId('server-entries')).toBeVisible()
    expect(api.listServerFiles).toHaveBeenCalledTimes(1)
  })

  it('narrows the rows at once while the server still searches, and puts the folder back when the words go', async () => {
    browse(AT)
    await screen.findByTestId('server-entries')
    api.listServerFiles.mockReturnValue(new Promise(() => undefined))
    await userEvent.type(screen.getByRole('textbox'), 'schnitt')
    expect(screen.getAllByTestId('server-entry-file')).toHaveLength(2)
    await userEvent.clear(screen.getByRole('textbox'))
    expect(screen.getAllByTestId('server-entry-file')).toHaveLength(6)
  })

  it('hands an empty search to the agent, with the folder and the words', async () => {
    browse(AT)
    await screen.findByTestId('server-entries')
    api.listServerFiles.mockResolvedValue(listing([]))
    await userEvent.type(screen.getByRole('textbox'), 'attika')
    const ask = await screen.findByTestId('server-search-ask')
    expect(decodeURIComponent(ask.getAttribute('href')!)).toContain('ask=Search the office server in “2024_017 Lindengasse/02 Pläne” for “attika”.')
  })

  it('searches the names below it, once the typing rests', async () => {
    browse(AT)
    await screen.findByTestId('server-entries')
    await userEvent.type(screen.getByRole('textbox'), 'schnitt')
    await waitFor(() => expect(api.listServerFiles).toHaveBeenLastCalledWith(PROJECT, expect.objectContaining({ path: AT, nameContains: 'schnitt' }), expect.anything()))
    expect(api.listServerFiles).toHaveBeenCalledTimes(2)
  })

  it('copies a file that opens here from its viewer, and leads to the copy', async () => {
    api.fileIntoProject.mockResolvedValue({ files: [kept(EG)] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await userEvent.click(within(rowOf(EG)).getByRole('link', { name: 'Open EP_Grundriss_EG_1-100_Index-C.pdf' }))
    const viewer = await screen.findByRole('dialog')
    await userEvent.click(within(viewer).getByRole('button', { name: 'Copy EP_Grundriss_EG_1-100_Index-C.pdf into the project' }))
    expect(api.fileIntoProject).toHaveBeenCalledWith(PROJECT, { paths: [EG], sameName: 'ask' })
    expect(await within(viewer).findByTestId('server-viewer-in-project')).toHaveTextContent('Copy in the project')
    expect(within(viewer).queryByTestId('server-viewer-keep')).toBeNull()
    expect(within(rowOf(EG)).getByTestId('server-file-in-project')).toHaveAttribute('href', expect.stringContaining('document-1'))
    expect(toast.success).toHaveBeenCalledWith('A copy of EP_Grundriss_EG_1-100_Index-C.pdf is now in the project.', expect.anything())
  })

  it('copies several at once, and names the ones that did not work', async () => {
    api.fileIntoProject.mockImplementation((_project: string, { paths }: { paths: string[] }) =>
      Promise.resolve({ files: paths.map((path, at) => (at === 0 ? kept(path, { status: 'failed', documentId: null, problem: 'too_large' }) : kept(path))) })
    )
    browse(AT)
    await screen.findByTestId('server-entries')
    expect(screen.queryByTestId('server-selection-bar')).toBeNull()
    await userEvent.click(screen.getByTestId('server-select-all'))
    expect(screen.getByTestId('server-selection-bar')).toHaveTextContent('6 selected')
    await userEvent.click(screen.getByTestId('server-selection-keep'))
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('could not be copied'), expect.anything()))
    expect(within(rowOf(EG)).getByRole('alert')).toHaveTextContent('it is too large')
    expect(api.fileIntoProject.mock.calls[0][1].paths).toHaveLength(6)
  })

  it('asks what to do about a name the project already has, and does only that', async () => {
    const conflict = { name: 'Grundriss EG.pdf', existingName: 'Grundriss EG.pdf', suggestedName: 'Grundriss EG (2).pdf' }
    api.fileIntoProject.mockImplementation((_project: string, { sameName }: { sameName: string }) =>
      Promise.resolve({ files: [sameName === 'ask' ? { ...kept(EG), status: 'name_taken', documentId: null, conflict } : kept(EG, { status: 'new_version', documentId: 'document-7' })] })
    )
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    const question = await screen.findByRole('dialog')
    expect(question).toHaveTextContent('If you keep both, the copy joins it as “Grundriss EG (2).pdf”.')
    expect(question).not.toHaveTextContent('/server/')
    expect(api.fileIntoProject).toHaveBeenCalledTimes(1)
    await userEvent.click(within(question).getByTestId('name-conflict-one-replace'))
    await waitFor(() => expect(api.fileIntoProject).toHaveBeenLastCalledWith(PROJECT, { paths: [EG], sameName: 'replace' }))
    expect(await within(rowOf(EG)).findByTestId('server-file-in-project')).toHaveAttribute('href', expect.stringContaining('document-7'))
  })

  it('copies nothing when that question is left', async () => {
    api.fileIntoProject.mockResolvedValue({ files: [{ ...kept(EG), status: 'name_taken', documentId: null, conflict: { name: 'Grundriss EG.pdf', existingName: 'Grundriss EG.pdf', suggestedName: 'Grundriss EG (2).pdf' } }] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.fileIntoProject).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()
    expect(within(rowOf(EG)).queryByRole('alert')).toBeNull()
  })

  it('says before the copying where it goes, and afterwards where it is', async () => {
    api.askFilingPlace.mockResolvedValue({ folderId: null, path: '02 Pläne', isNew: true })
    api.fileIntoProject.mockResolvedValue({ files: [kept(EG, { filedIn: { folderId: 'f-plans', path: '02 Pläne', isNew: true }, sameAs: { documentId: 'document-9', name: 'EG alt.pdf' } })] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await userEvent.click(within(rowOf(EG)).getByTestId('server-select'))
    expect(await screen.findByTestId('server-goes-into')).toHaveTextContent('into the new folder “02 Pläne”')
    expect(api.askFilingPlace).toHaveBeenCalledWith(PROJECT, AT, expect.anything())
    await userEvent.click(screen.getByTestId('server-selection-keep'))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ description: 'In the new folder “02 Pläne”. The project already had the same file, as “EG alt.pdf”.' }))
    )
  })

  it('takes a copy back, and offers it for copying again', async () => {
    api.fileIntoProject.mockResolvedValue({ files: [kept(EG)] })
    bin.startDocumentBinRun.mockResolvedValue({ id: 'run', status: 'binned', binned: ['document-1'] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    await within(rowOf(EG)).findByTestId('server-file-in-project')
    const { action } = vi.mocked(toast.success).mock.calls[0][1] as { action: { label: string; onClick: () => void } }
    expect(action.label).toBe('Undo')
    act(() => action.onClick())
    await waitFor(() => expect(within(rowOf(EG)).queryByTestId('server-file-in-project')).toBeNull())
    expect(bin.startDocumentBinRun).toHaveBeenCalledExactlyOnceWith(['document-1'])
    expect(toast.success).toHaveBeenLastCalledWith('The copy of EP_Grundriss_EG_1-100_Index-C.pdf is in the bin.')
  })

  it('offers no undo for what the project had before', async () => {
    api.fileIntoProject.mockResolvedValue({ files: [kept(EG, { status: 'already_there' })] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: expect.objectContaining({ label: 'Show' }) })))
  })

  it.each([
    ['folder-question-existing', { folderId: 'f-planning' }],
    ['folder-question-new', {}],
  ])('asks before a second folder with the same number is made: %s', async (press, into) => {
    api.askFilingPlace.mockResolvedValue({ folderId: null, path: '02 Pläne', isNew: true, alike: { folderId: 'f-planning', path: '02 Ausführungsplanung' } })
    api.fileIntoProject.mockResolvedValue({ files: [kept(EG)] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    expect(await screen.findByRole('dialog')).toHaveTextContent('Into the folder “02 Ausführungsplanung”?')
    expect(api.fileIntoProject).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId(press))
    await waitFor(() => expect(api.fileIntoProject).toHaveBeenCalledExactlyOnceWith(PROJECT, { paths: [EG], sameName: 'ask', ...into }))
  })

  it('asks before it starts a folder of its own beside those of the project, and copies into the one picked instead', async () => {
    server.use(http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [{ id: 'f-permit', parentId: null, name: 'Einreichung', path: 'Einreichung', access: 'write' }], rootAccess: 'write' })))
    api.askFilingPlace.mockResolvedValue({ folderId: null, path: '04_Ausführung/Pläne', isNew: true, startsTree: true })
    api.fileIntoProject.mockResolvedValue({ files: [kept(EG)] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    expect(await screen.findByRole('dialog')).toHaveTextContent('Make a new folder “04_Ausführung/Pläne”?')
    await userEvent.click(screen.getByTestId('folder-question-other'))
    await userEvent.click(await screen.findByTestId('folder-picker-f-permit'))
    await waitFor(() => expect(api.fileIntoProject).toHaveBeenCalledExactlyOnceWith(PROJECT, { paths: [EG], sameName: 'ask', folderId: 'f-permit' }))
  })

  const similar = { name: 'EG.pdf', existingName: 'Grundriss_EG_Index_C.pdf', existingDocumentId: 'document-7', suggestedName: 'EG.pdf', samePlan: true }

  it('keeps both where the project has a file of a similar name, unless the person says otherwise', async () => {
    api.fileIntoProject.mockImplementation((_project: string, { sameName }: { sameName: string }) =>
      Promise.resolve({ files: [sameName === 'ask' ? { ...kept(EG), status: 'name_taken', documentId: null, conflict: similar } : kept(EG)] })
    )
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    const question = await screen.findByRole('dialog')
    expect(question).toHaveTextContent('If you keep both, “Grundriss_EG_Index_C.pdf” stays as it is.')
    await waitFor(() => expect(within(question).getByTestId('name-conflict-one-both')).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(api.fileIntoProject).toHaveBeenLastCalledWith(PROJECT, { paths: [EG], sameName: 'keep_both' }))
    expect(api.fileIntoProject).toHaveBeenCalledTimes(2)
  })

  it('names the one document the copy shall follow, says so, and takes it back', async () => {
    api.fileIntoProject.mockImplementation((_project: string, { documentId }: { documentId?: string }) =>
      Promise.resolve({
        files: [documentId ? kept(EG, { status: 'new_version', name: 'EG.pdf', follows: { documentId, name: 'Grundriss_EG_Index_C.pdf' } }) : { ...kept(EG), status: 'name_taken', documentId: null, conflict: similar }],
      })
    )
    bin.startDocumentBinRun.mockResolvedValue({ id: 'run', status: 'binned', binned: ['document-1'] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into the project')
    const question = await screen.findByRole('dialog')
    await userEvent.click(within(question).getByTestId('name-conflict-one-replace'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('EG.pdf is now the new revision of “Grundriss_EG_Index_C.pdf” in the project.', expect.anything()))
    expect(api.fileIntoProject).toHaveBeenLastCalledWith(PROJECT, { paths: [EG], documentId: 'document-7' })
    expect(api.fileIntoProject).toHaveBeenCalledTimes(2)
    const { action } = vi.mocked(toast.success).mock.calls[0][1] as { action: { label: string; onClick: () => void } }
    act(() => action.onClick())
    await waitFor(() => expect(bin.startDocumentBinRun).toHaveBeenCalledExactlyOnceWith(['document-1']))
  })

  it('leads to the folder several copies are in, and leaves time to read where that is', async () => {
    api.fileIntoProject.mockImplementation((_project: string, { paths }: { paths: string[] }) => Promise.resolve({ files: paths.map((path) => kept(path, { filedIn: { folderId: 'f-plans', path: '02 Pläne', isNew: false } })) }))
    browse(AT)
    await screen.findByTestId('server-entries')
    await userEvent.click(screen.getByTestId('server-select-all'))
    await userEvent.click(screen.getByTestId('server-selection-keep'))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    const { cancel, duration } = vi.mocked(toast.success).mock.calls[0][1] as unknown as { cancel: { onClick: () => void }; duration: number }
    expect(duration).toBeGreaterThanOrEqual(20_000)
    cancel.onClick()
    expect(nav.push).toHaveBeenCalledExactlyOnceWith(`/app/projects/${PROJECT}/files?folder=f-plans`)
  })

  it('copies into another folder when somebody picks one', async () => {
    server.use(http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [{ id: 'f-permit', parentId: null, name: 'Einreichung', path: 'Einreichung', access: 'write' }, { id: 'f-closed', parentId: null, name: 'Verträge', path: 'Verträge', access: 'read' }], rootAccess: 'write' })))
    api.fileIntoProject.mockResolvedValue({ files: [kept(EG)] })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Copy into another folder …')
    expect(await screen.findByTestId('folder-picker-f-closed')).toBeDisabled()
    await userEvent.click(screen.getByTestId('folder-picker-f-permit'))
    expect(api.fileIntoProject).toHaveBeenCalledExactlyOnceWith(PROJECT, { paths: [EG], sameName: 'ask', folderId: 'f-permit' })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ description: expect.stringContaining('“Einreichung”') })))
  })

  const copyAll = async (): Promise<void> => {
    browse(AT)
    await screen.findByTestId('server-entries')
    await userEvent.click(within(rowOf(`${AT}/_alt`)).getByTestId('server-entry-folder-menu'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Copy into the project' }))
  }
  const plan = { files: 14, bytes: 14_000, alreadyThere: 2, notTaken: 0, unopened: 0, complete: true, most: 5000 }

  it('has the office’s side copy a whole folder, and shows how far it is', async () => {
    api.askKeepPlan.mockResolvedValue(plan)
    api.startKeepRun.mockResolvedValue(copyRun({ folder: `${AT}/_alt`, total: 14, done: 0 }))
    await copyAll()
    expect(await screen.findByText('“_alt”: 0 of 14 files copied')).toBeVisible()
    expect(api.startKeepRun).toHaveBeenCalledExactlyOnceWith(PROJECT, { folder: `${AT}/_alt`, sameName: 'ask' })
    expect(api.fileIntoProject).not.toHaveBeenCalled()
  })

  it.each([['Copy', 1], ['Cancel', 0]] as const)('says how much a very large folder is before it copies: %s', async (answer, started) => {
    api.askKeepPlan.mockResolvedValue({ ...plan, files: 2900, bytes: 3 * 1024 ** 3 })
    api.startKeepRun.mockResolvedValue(copyRun({ total: 2900 }))
    await copyAll()
    const asked = await screen.findByRole('dialog', { name: 'Copy 2,900 files into the project?' })
    expect(asked).toHaveTextContent('2 files are already in the project')
    expect(api.startKeepRun).not.toHaveBeenCalled()
    await userEvent.click(within(asked).getByRole('button', { name: answer }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.startKeepRun).toHaveBeenCalledTimes(started)
  })

  it.each([
    ['is too much for one go', { ...plan, files: 5200 }, 'error', /5,200/],
    ['is there already', { ...plan, files: 0 }, 'success', /already in the project/],
  ] as const)('copies nothing of a folder that %s, and says so', async (_, answer, tone, words) => {
    api.askKeepPlan.mockResolvedValue(answer)
    await copyAll()
    await waitFor(() => expect(toast[tone]).toHaveBeenCalledWith(expect.stringMatching(words)))
    expect(api.startKeepRun).not.toHaveBeenCalled()
  })

  it('selects every file of a long folder, also those not on screen, and copies them on the office’s side', async () => {
    const all = Array.from({ length: 260 }, (_, at) => ({ path: `${AT}/${at}.pdf`, kind: 'file' as const, size: 1 }))
    api.listServerFiles.mockImplementation((_project: string, { limit = 200 }: { limit?: number }) => Promise.resolve(listing(all.slice(0, limit), { total: 260, next_offset: limit < 260 ? limit : null, complete: limit >= 260 })))
    api.startKeepRun.mockResolvedValue(copyRun({ total: 260 }))
    browse(AT)
    await userEvent.click(await screen.findByTestId('server-select-all'))
    expect(screen.getByTestId('server-selection-bar')).toHaveTextContent('200 selected')
    await userEvent.click(screen.getByRole('button', { name: 'Select all 260' }))
    await waitFor(() => expect(screen.getByTestId('server-selection-bar')).toHaveTextContent('260 selected'))
    await userEvent.click(screen.getByTestId('server-selection-keep'))
    await userEvent.click(await screen.findByTestId('heavy-copy-confirm'))
    await waitFor(() => expect(api.startKeepRun).toHaveBeenCalledExactlyOnceWith(PROJECT, { paths: all.map(({ path }) => path), sameName: 'ask' }))
  })

  it('downloads a file, and says so when that did not work', async () => {
    downloadFetched.mockResolvedValue({ saved: false })
    browse(AT)
    await screen.findByTestId('server-entries')
    await chooses(rowOf(EG), 'Download')
    expect(downloadFetched).toHaveBeenCalledWith(expect.stringContaining('/server-files/content'), 'EP_Grundriss_EG_1-100_Index-C.pdf')
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
  })

  it('lets who only reads look and download, no more', async () => {
    browse(AT, { mayKeep: false })
    await screen.findByTestId('server-entries')
    expect(screen.queryByTestId('server-select-all')).toBeNull()
    await userEvent.click(within(rowOf(EG)).getByTestId('server-file-menu'))
    expect((await screen.findAllByRole('menuitem')).map(({ textContent }) => textContent)).toEqual(['Download'])
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(rowOf(EG)).getByRole('link'))
    const viewer = await screen.findByRole('dialog')
    expect(within(viewer).getByTestId('server-viewer-download')).toBeVisible()
    expect(within(viewer).queryByTestId('server-viewer-keep')).toBeNull()
  })

  it('fetches the rest when asked', async () => {
    const rest = { path: `${AT}/later.pdf`, kind: 'file' as const, size: 1 }
    api.listServerFiles.mockImplementation((_project: string, { offset }: { offset?: number }) => Promise.resolve(offset ? listing([rest]) : listing(PLANS, { total: 8, next_offset: 7, complete: false })))
    browse(AT)
    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(rowOf(rest.path)).toBeVisible())
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('asks nothing of a server that is away, and says what still works and whom to tell', async () => {
    browse(AT, { folders: [linkedFolder({ connected: false, awaySince: '2026-12-20T08:15:00Z' })] })
    const away = await screen.findByTestId('server-away')
    expect(away).toHaveTextContent('The office server is not reachable just now.')
    expect(away).toHaveTextContent('Copies in the project are still there.')
    expect(away).toHaveTextContent(/your office administrators are told automatically\.\s*SRV-BUERO, last reachable .*20/)
    expect(screen.queryByTestId('server-entries')).toBeNull()
    expect(api.listServerFiles).not.toHaveBeenCalled()
  })

  it('keeps the folder and the open file in place while the server drops out, and lets nothing be pressed in the list', async () => {
    api.listServerFiles.mockResolvedValue(listing(PLANS))
    browse(EG)
    expect(await screen.findByRole('dialog', { name: /EP_Grundriss_EG/ })).toBeVisible()
    api.listLinkedFolders.mockResolvedValue({ folders: [linkedFolder({ connected: false, awaySince: '2026-12-20T08:15:00Z' })] })
    act(() => void office.changed())
    expect(await screen.findByTestId('server-away')).toBeVisible()
    expect(screen.getByRole('dialog', { name: /EP_Grundriss_EG/ })).toBeVisible()
    expect(rowOf(EG).closest('[inert]')).not.toBeNull()
    api.listLinkedFolders.mockResolvedValue({ folders: [linkedFolder()] })
    act(() => void office.changed())
    await waitFor(() => expect(screen.queryByTestId('server-away')).toBeNull())
    expect(rowOf(EG).closest('[inert]')).toBeNull()
  })

  it('shows nothing of a folder that is no longer shared', async () => {
    api.listServerFiles.mockResolvedValue(listing(PLANS))
    browse(AT)
    await screen.findByTestId('server-entries')
    api.listLinkedFolders.mockResolvedValue({ folders: [linkedFolder({ problem: 'not_shared' })] })
    act(() => void office.changed())
    expect(await screen.findByTestId('server-away')).toBeVisible()
    expect(screen.queryByTestId('server-entries')).toBeNull()
  })

  it('promises no message about a server the office disconnected itself', async () => {
    browse(AT, { folders: [linkedFolder({ connected: false, signedOff: true, awaySince: '2026-12-20T08:15:00Z' })] })
    const away = await screen.findByTestId('server-away')
    expect(away).toHaveTextContent('The office server is disconnected.')
    expect(away).toHaveTextContent('once your office administrators connect it again')
    expect(away).not.toHaveTextContent('automatically')
  })

  it.each([
    [linkedFolder({ problem: 'unreachable' }), '“2024_017 Lindengasse” on SRV-BUERO is not reachable'],
    [linkedFolder({ problem: 'not_shared' }), 'is no longer shared on SRV-BUERO'],
  ])('tells a missing drive from a folder that is no longer shared', async (folder, words) => {
    browse(AT, { folders: [folder] })
    expect(await screen.findByTestId('server-away')).toHaveTextContent(words)
  })

  it('tells a server that just went away from a folder that is gone and from a failure', async () => {
    api.listServerFiles.mockRejectedValue(new ApiRequestError('away', 503, 'server_away'))
    const first = browse(AT)
    expect(await screen.findByTestId('server-away')).toBeVisible()
    first.unmount()
    api.listServerFiles.mockRejectedValue(new ApiRequestError('gone', 404, 'not_found'))
    const second = browse(AT)
    expect(await screen.findByTestId('server-folder-gone')).toBeVisible()
    second.unmount()
    api.listServerFiles.mockRejectedValue(new Error('down'))
    browse(AT)
    expect(await screen.findByText('This folder could not be loaded')).toBeVisible()
  })

  it('says that a folder does not belong to the project, without asking the server', async () => {
    browse('/server/Somebody else')
    expect(await screen.findByTestId('server-folder-unlinked')).toBeVisible()
    expect(api.listServerFiles).not.toHaveBeenCalled()
  })
})

describe('beside the project’s own hits', () => {
  const search = (words: string, folders: readonly LinkedFolder[] = PLACE.folders) => render(<FoundOnServer projectId={PROJECT} words={words} folders={folders} mayKeep />)
  const MANY = Array.from({ length: 19 }, (_, at) => ({ path: `${AT}/EG ${at}.pdf`, kind: 'file' as const, size: 1 }))

  it('shows the five newest of the whole server, and all of them when asked', async () => {
    api.listServerFiles.mockResolvedValue(listing(MANY))
    search('eg')
    await waitFor(() => expect(screen.getAllByTestId('server-entry-file')).toHaveLength(5))
    expect(api.listServerFiles).toHaveBeenCalledWith(PROJECT, expect.objectContaining({ path: '/server/', nameContains: 'eg' }), expect.anything())
    expect(screen.getByTestId('server-search-ask')).toHaveAttribute('href', expect.stringContaining('eg'))
    await userEvent.click(screen.getByRole('button', { name: 'Show all 19' }))
    expect(screen.getAllByTestId('server-entry-file')).toHaveLength(19)
  })

  it('copies from the menu of a row, whatever program opens the file', async () => {
    const drawing = `${AT}/Lindengasse_Einreichung.dwg`
    api.listServerFiles.mockResolvedValue(listing(PLANS.filter(({ path }) => path === EG || path === drawing)))
    api.fileIntoProject.mockResolvedValue({ files: [kept(drawing)] })
    search('lindengasse')
    await screen.findByTestId('server-entries')
    await chooses(rowOf(drawing), 'Copy into the project')
    expect(api.fileIntoProject).toHaveBeenCalledWith(PROJECT, { paths: [drawing], sameName: 'ask' })
    expect(await within(rowOf(drawing)).findByTestId('server-file-in-project')).toBeVisible()
  })

  it('says so where the server has nothing, and leads on to the agent', async () => {
    api.listServerFiles.mockResolvedValue(listing([]))
    search('attika')
    expect(await screen.findByTestId('server-search-ask')).toHaveAttribute('href', expect.stringContaining('attika'))
  })

  it('asks nothing of a server that is away', async () => {
    search('eg', [linkedFolder({ connected: false })])
    expect(screen.getByTestId('found-on-server')).toHaveTextContent('not reachable')
    expect(api.listServerFiles).not.toHaveBeenCalled()
  })
})

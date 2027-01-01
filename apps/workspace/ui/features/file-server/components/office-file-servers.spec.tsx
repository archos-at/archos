import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import userEvent from '@testing-library/user-event'
import { act, fireEvent, render, screen, waitFor, within } from '@/test-utils'

const api = vi.hoisted(() => ({
  listFileServers: vi.fn(),
  listServerCopies: vi.fn(),
  createServerCode: vi.fn(),
  disconnectFileServer: vi.fn(),
  removeFileServer: vi.fn(),
  withdrawInvitation: vi.fn(),
  listFoldersToLink: vi.fn(),
  linkServerFolders: vi.fn(),
  unlinkServerFolder: vi.fn(),
}))
const office = vi.hoisted(() => ({ changed: [] as (() => unknown)[] }))
const projects = vi.hoisted(() => ({ listProjects: vi.fn(), createProject: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)
vi.mock('@/adapters/api/projects-client', () => projects)
const lifecycle = vi.hoisted(() => ({ deleteEmptyProject: vi.fn() }))
vi.mock('@/adapters/api/project-lifecycle-client', () => lifecycle)
const members = vi.hoisted(() => ({ listPeopleWithAccess: vi.fn() }))
vi.mock('@/adapters/api/project-members-client', () => members)
vi.mock('../hooks/use-office-events', () => ({ useOfficeEvents: (changed: () => unknown) => void office.changed.push(changed) }))
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn(() => 'working') } }))
const bin = vi.hoisted(() => ({ startDocumentBinRun: vi.fn(), restoreDocumentBinRun: vi.fn(), fetchDocumentBinRun: vi.fn(), fetchDocumentBinTerms: vi.fn() }))
vi.mock('@/lib/projects/document-bin-runs/client', () => bin)

import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import type { FolderLink } from '@/lib/file-server/folder-links'
import type { FileServersView } from '@/lib/file-server/wire'
import { ago, ARCHIVE_FOLDERS, folderToLink, MANY_FOLDERS, openInvitation, PROJECT_FOLDERS, PROJECTS, serverCopied, serverFixture, serversFixture, SHARED_FOLDERS, updateFixture } from '../fixtures'
import { OfficeFileServers } from './office-file-servers'

const linked = { folder: PROJECT_FOLDERS[0].folder, projectId: PROJECTS[0].id, projectName: PROJECTS[0].name, missing: false }
const rowOf = (folder: string): HTMLElement => screen.getAllByTestId('file-server-folder').find((row) => row.dataset.folder === folder)!
const officeChanged = (): Promise<void> => act(async () => void (await Promise.all(office.changed.map((changed) => changed()))))

function show(view: FileServersView): void {
  api.listFileServers.mockResolvedValue(view)
  render(<OfficeFileServers initial={view} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')
  office.changed.length = 0
  projects.listProjects.mockResolvedValue(PROJECTS)
  lifecycle.deleteEmptyProject.mockResolvedValue({})
  members.listPeopleWithAccess.mockResolvedValue(['Anna', 'Bert', 'Clara', 'Dora', 'Emil', 'Fanny'].map((name) => ({ userId: name, name })))
  projects.createProject.mockImplementation((name: string) => Promise.resolve({ id: `made-${name}`, name }))
  api.createServerCode.mockResolvedValue({ code: '7K3QD-M9XTB-4RWHZ-P2VCE', expiresAt: ago(-1) })
  api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) => Promise.resolve({ linked: links, failed: [] }))
  api.unlinkServerFolder.mockResolvedValue({ folders: [] })
  api.disconnectFileServer.mockResolvedValue(undefined)
  api.removeFileServer.mockResolvedValue(undefined)
  api.listServerCopies.mockResolvedValue({ copies: [], complete: true })
  api.withdrawInvitation.mockResolvedValue(undefined)
  bin.fetchDocumentBinTerms.mockResolvedValue({ restorableUntil: '2027-01-30T09:00:00.000Z' })
  api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
    Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: [], complete: true, folders: path === '' ? SHARED_FOLDERS : path === 'Projekte' ? PROJECT_FOLDERS : path === 'Archiv' ? ARCHIVE_FOLDERS : [] })
  )
})
afterEach(() => vi.useRealTimers())

describe('what an office asks about its server', () => {
  it('lists every copy with who made it, and leads to who opened what', async () => {
    api.listServerCopies.mockResolvedValue({ copies: [serverCopied(), serverCopied({ documentId: 'doc-2', name: 'Lageplan.pdf', copiedBy: null })], complete: true })
    show(serversFixture(serverFixture()))
    const row = await screen.findByRole('button', { name: 'Copies in projects 2' })
    expect(screen.queryByTestId('file-server-copy')).toBeNull()
    await userEvent.click(row)
    const [first, second] = await screen.findAllByTestId('file-server-copy')
    expect(first).toHaveTextContent(/Wohnhaus Lindengasse · Anna Berger · /)
    expect(within(first).getByRole('link', { name: 'Brandschutzkonzept.pdf' })).toHaveAttribute('href', expect.stringContaining('/app/projects/lindengasse/files'))
    expect(second).not.toHaveTextContent('Anna Berger')
    expect(screen.getByTestId('file-server-log')).toHaveAttribute('href', '/app/organization/download-log?source=server')
  })

  it('says that nothing was copied', async () => {
    show(serversFixture(serverFixture()))
    expect(await screen.findByText('none')).toBeVisible()
    expect(screen.queryByTestId('file-server-copies-show')).toBeNull()
  })

  it('offers to ask again when the copies could not be loaded', async () => {
    api.listServerCopies.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ copies: [serverCopied()], complete: true })
    show(serversFixture(serverFixture()))
    await userEvent.click(await screen.findByRole('button', { name: /Load again/ }))
    expect(await screen.findByRole('button', { name: 'Copies in projects 1' })).toBeVisible()
  })

  describe('deleting its copies together', () => {
    const toDelete = { projects: [{ projectId: 'lindengasse', projectName: 'Wohnhaus Lindengasse', documentIds: ['doc-1', 'doc-2'] }, { projectId: 'seestadt', projectName: 'Seestadt', documentIds: ['doc-3'] }], stay: 1 }
    const ended = (documentIds: readonly string[], more: object = {}) => ({ id: `run-${documentIds[0]}`, status: 'binned', total: documentIds.length, done: documentIds.length, binned: [...documentIds], refused: [], restored: [], restoreFailed: [], restorableUntil: '2027-01-30T09:00:00.000Z', subpages: 0, folders: { binned: [], refused: [], restored: [], restoreFailed: [] }, ...more })
    const disconnected = serverFixture({ connected: false, signedOff: true })

    it('is offered only for a disconnected server with copies nobody worked on', async () => {
      api.listServerCopies.mockResolvedValue({ copies: [serverCopied({ stays: true })], complete: true, toDelete: { projects: [], stay: 1 } })
      show(serversFixture(disconnected))
      await userEvent.click(await screen.findByRole('button', { name: 'Copies in projects 1' }))
      expect(await screen.findByTestId('file-server-copy')).toBeVisible()
      expect(screen.queryByTestId('file-server-copies-delete')).toBeNull()
    })

    it('says how many files of which projects go and what stays, then bins them project by project, and can undo it', async () => {
      api.listServerCopies.mockResolvedValue({ copies: [serverCopied()], complete: true, toDelete })
      bin.startDocumentBinRun.mockImplementation(async (ids: readonly string[]) => ended(ids))
      bin.restoreDocumentBinRun.mockImplementation(async (id: string) => ended([id], { status: 'restored', restored: [id] }))
      show(serversFixture(disconnected))
      await userEvent.click(await screen.findByTestId('file-server-copies-show'))
      await userEvent.click(await screen.findByTestId('file-server-copies-delete'))
      const question = await screen.findByRole('dialog', { name: 'Delete 3 copies?' })
      expect(within(question).getByTestId('file-server-copies-delete-projects')).toHaveTextContent('Wohnhaus Lindengasse2Seestadt1')
      expect(within(question).getByTestId('file-server-copies-delete-stays')).toHaveTextContent('1 copy stays')
      expect(bin.startDocumentBinRun).not.toHaveBeenCalled()

      api.listServerCopies.mockResolvedValue({ copies: [], complete: true })
      await userEvent.click(within(question).getByTestId('file-server-copies-delete-confirm'))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('3 files'), expect.anything()))
      expect(bin.startDocumentBinRun.mock.calls).toEqual([[['doc-1', 'doc-2']], [['doc-3']]])
      expect(await screen.findByText('none')).toBeVisible()

      const [, { action }] = vi.mocked(toast.success).mock.calls.at(-1) as unknown as [string, { action: { onClick: () => void } }]
      act(() => action.onClick())
      await waitFor(() => expect(bin.restoreDocumentBinRun.mock.calls).toEqual([['run-doc-1'], ['run-doc-3']]))
    })

    it('says before the server is removed that this is the last chance', async () => {
      api.listServerCopies.mockResolvedValue({ copies: [serverCopied()], complete: true, toDelete })
      show(serversFixture(disconnected))
      await screen.findByRole('button', { name: 'Copies in projects 1' })
      await userEvent.click(screen.getByTestId('file-server-disconnect'))
      expect(await screen.findByRole('dialog')).toHaveTextContent('all at once only before this')
    })
  })

  it('keeps who connected it, what it shares and what is stored one press away', async () => {
    show(serversFixture(serverFixture({ reading: { files: 48_210, read: 48_210, withoutText: 2_204, waiting: 0 } })))
    expect(screen.getByTestId('file-server-reading')).toHaveTextContent(/ · connected by Anna Berger$/)
    await userEvent.click(screen.getByTestId('file-server-kept'))
    const about = await screen.findByTestId('file-server-about')
    for (const words of ['Your files stay on your server.', 'Version 0.1.0.148', 'Shared: Projekte, Archiv.', '2,204 files have no readable text']) expect(about).toHaveTextContent(words)
    expect(within(about).getByRole('link', { name: 'Providers and countries, the AI’s too' })).toHaveAttribute('href', '/legal/subprocessors')
  })
})

describe('before a server is connected', () => {
  it('offers one thing to do, and makes no code until somebody wants to connect', async () => {
    show(serversFixture())
    expect(screen.getByText(/^No office server connected yet/)).toBeVisible()
    expect(screen.queryByTestId('file-server-matching')).toBeNull()
    expect(api.createServerCode).not.toHaveBeenCalled()
  })

  it('has the download one press away for whoever is at the server, and gives way to the folders once the server is there', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    const window = await screen.findByRole('dialog')
    await userEvent.click(within(window).getByTestId('file-server-other-way'))
    expect(within(window).getByTestId('file-server-download')).toHaveAttribute('href', '/api/file-server/installer/windows')
    expect(within(window).getByTestId('file-server-waiting')).toBeEmptyDOMElement()
    fireEvent.click(within(window).getByTestId('file-server-download'))
    expect(within(window).getByTestId('file-server-waiting')).toHaveTextContent('Now open the downloaded file. You can close this window.')

    api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ connectedAt: ago(0) })))
    await officeChanged()
    expect(within(window).getByTestId('file-server-arrived')).toHaveTextContent('SRV-BUERO is connected')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3_000 })
    expect(screen.getByTestId('file-server-matching')).toHaveFocus()
  })

  it('starts with one way that fits everybody, and asks nobody where they sit', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    expect(await screen.findByTestId('file-server-invitation-copy')).toHaveClass('bg-primary')
    const window = screen.getByRole('dialog')
    expect(window).toHaveTextContent(/Open this link on the server that holds your plans, or send it to your IT/)
    expect(within(window).queryByRole('heading', { level: 3 })).toBeNull()
    expect(within(window).queryByTestId('file-server-download')).toBeNull()
  })

  it('has a link for whoever looks after the server, one however often it is copied', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    const copy = await screen.findByTestId('file-server-invitation-copy')
    expect(api.createServerCode).not.toHaveBeenCalled()
    await userEvent.click(copy)
    expect(screen.getByTestId('file-server-waiting')).toHaveTextContent('As soon as the server is connected')
    await userEvent.click(copy)
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/connect-server#code=7K3QD-M9XTB-4RWHZ-P2VCE`)
    expect(api.createServerCode.mock.calls).toEqual([[{ asLink: true }]])
  })

  it('shows the link when it cannot be copied, and says when there is none', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    const copy = await screen.findByTestId('file-server-invitation-copy')
    api.createServerCode.mockRejectedValueOnce(new Error('down'))
    await userEvent.click(copy)
    expect(toast.error).toHaveBeenLastCalledWith('The link could not be created. Please try again.')
    vi.spyOn(navigator.clipboard, 'write').mockRejectedValueOnce(new Error('not allowed'))
    await userEvent.click(copy)
    const shown = await screen.findByText(/\/connect-server#code=7K3QD/)
    expect(shown).toBeVisible()
    expect(shown).toHaveClass('ph-no-capture')
    expect(screen.getByTestId('file-server-waiting')).toBeEmptyDOMElement()
  })

  it('has for every other server something to paste that holds the code and the address', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    await userEvent.click(await screen.findByTestId('file-server-other-way'))
    expect(await screen.findByText('7K3QD-M9XTB-4RWHZ-P2VCE')).toHaveClass('ph-no-capture')
    expect(screen.getAllByTestId('file-server-download')).toHaveLength(1)
    await userEvent.click(screen.getByTestId('file-server-kind-linux'))
    expect(screen.getByText(/install-.*\.sh --code 7K3QD-M9XTB-4RWHZ-P2VCE --workspace http/)).toHaveClass('ph-no-capture')
    expect(screen.getByTestId('file-server-for-it')).toHaveTextContent('downloads.example.com')
    expect(api.createServerCode).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByTestId('file-server-line-copy'))
    expect(screen.getByTestId('file-server-waiting')).toHaveTextContent('Copied.')
  })

  it('says on the page itself that nothing can be downloaded yet, instead of a button that leads nowhere', () => {
    show({ servers: [], installers: [], containerImage: null, invitations: [] })
    expect(screen.getByTestId('file-server-not-offered')).toHaveTextContent('cannot be downloaded here yet')
    expect(screen.queryByTestId('file-server-connect-start')).toBeNull()
  })

  it('writes the e-mail to whoever looks after the server, with the link that was copied before', async () => {
    const opened: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      opened.push(this.href)
    })
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    await userEvent.click(await screen.findByTestId('file-server-invitation-copy'))
    await userEvent.click(screen.getByTestId('file-server-invitation-mail'))
    await waitFor(() => expect(opened).toHaveLength(1))
    const mail = new URL(opened[0])
    expect([mail.protocol, mail.pathname]).toEqual(['mailto:', ''])
    expect(mail.searchParams.get('body')).toContain(`${window.location.origin}/connect-server#code=7K3QD-M9XTB-4RWHZ-P2VCE\n`)
    expect(screen.getByTestId('file-server-waiting')).toHaveTextContent('If no mail program opened')
    expect(api.createServerCode).toHaveBeenCalledOnce()
    click.mockRestore()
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

describe('the links that are still open', () => {
  const open = [openInvitation(), openInvitation({ id: 'b'.repeat(64), madeBy: null })]

  it.each([['before', serversFixture()], ['beside', serversFixture(serverFixture())]])('are one line each, %s a connected server', (_when, view) => {
    show({ ...view, invitations: open })
    const lines = screen.getAllByTestId('file-server-invitation')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toHaveTextContent(/^By Anna Berger, valid until .+Withdraw$/)
    expect(lines[1]).toHaveTextContent(/^Valid until .+Withdraw$/)
  })

  it('stand above the long list of folders', () => {
    show({ ...serversFixture(serverFixture()), invitations: open })
    const following = screen.getByTestId('file-server-invitations').compareDocumentPosition(screen.getByTestId('file-server-matching')) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(following).toBeTruthy()
  })

  it('are not spoken of when there are none', () => {
    show(serversFixture(serverFixture()))
    expect(screen.queryByTestId('file-server-invitations')).toBeNull()
  })

  it('are there once the window that made one is closed', async () => {
    show(serversFixture())
    await userEvent.click(screen.getByTestId('file-server-connect-start'))
    await userEvent.click(await screen.findByTestId('file-server-invitation-copy'))
    api.listFileServers.mockResolvedValue({ ...serversFixture(), invitations: [openInvitation()] })
    await userEvent.keyboard('{Escape}')
    expect(await screen.findByTestId('file-server-invitation')).toBeVisible()
  })

  it.each([
    [undefined, 'success', 'The link is withdrawn. Nobody can connect a server with it any more.'],
    [new ApiRequestError('gone', 404), 'error', 'This link was used in the meantime or has expired.'],
    [new Error('down'), 'error', 'The link still works. Please try again.'],
  ] as const)('can be withdrawn, and says how that went', async (failure, how, said) => {
    show({ ...serversFixture(), invitations: open })
    if (failure) api.withdrawInvitation.mockRejectedValue(failure)
    api.listFileServers.mockResolvedValue({ ...serversFixture(), invitations: open.slice(1) })
    await userEvent.click(screen.getByRole('button', { name: /^By Anna Berger.*: withdraw$/ }))
    expect(api.withdrawInvitation).toHaveBeenCalledExactlyOnceWith(open[0].id)
    expect(toast[how]).toHaveBeenCalledExactlyOnceWith(said)
    await waitFor(() => expect(screen.getAllByTestId('file-server-invitation')).toHaveLength(1))
  })
})

describe('a connected server', () => {
  it('says that it answers and how far the reading is', async () => {
    show(serversFixture(serverFixture()))
    const card = screen.getByTestId('file-server')
    expect(within(card).getByTestId('file-server-state')).toHaveTextContent('Connected')
    expect(within(card).getByTestId('file-server-reading')).toHaveTextContent('31,990 of 48,210 files read')
    expect(card).toHaveTextContent('You need not wait.')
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

  it('says that a server is disconnected, and connects it again without losing the links', async () => {
    const ended = serverFixture({ connected: false, signedOff: true, links: [linked] })
    show(serversFixture(ended))
    expect(screen.getByTestId('file-server-state')).toHaveTextContent('Disconnected, last connected')
    expect(screen.getByTestId('file-server-away-hint')).toHaveTextContent('they keep their projects')
    expect(screen.getByTestId('file-server-disconnect')).toHaveTextContent('Remove')
    await userEvent.click(screen.getByTestId('file-server-connect-again'))
    expect(await screen.findByTestId('file-server-invitation-copy')).toBeVisible()
    api.listFileServers.mockResolvedValue(serversFixture({ ...ended, connected: true, signedOff: false, connectedAt: ago(0) }))
    await officeChanged()
    expect(screen.getByTestId('file-server-arrived')).toHaveTextContent('SRV-BUERO is connected')
  })

  it('says once it is read through how many files can be searched', () => {
    show(serversFixture(serverFixture({ reading: { files: 48_210, read: 48_210, withoutText: 2_204, waiting: 0 } })))
    expect(screen.getByTestId('file-server-reading')).toHaveTextContent('48,210 files searchable')
    expect(screen.getByTestId('file-server')).not.toHaveTextContent('You need not wait.')
  })

  it('says nothing about its program while there is nothing to do', () => {
    show(serversFixture(serverFixture(), serverFixture({ id: 'server-2', update: null })))
    expect(screen.queryByTestId('file-server-update')).toBeNull()
  })

  it.each([
    [updateFixture('stuck', { problem: 'update_failed', host: 'downloads.example.com' }), /has not arrived.*keeps working.*port 443 to downloads\.example\.com/],
    [updateFixture('stuck', { problem: 'update_untrusted' }), /arrived changed and was thrown away/],
    [updateFixture('stuck', { problem: 'update_failed' }), /enough space/],
    [updateFixture('failed'), /did not run on the server.*need not do anything/],
  ])('says why an update is missing and what to do: $state $problem', (update, words) => {
    show(serversFixture(serverFixture({ update })))
    expect(screen.getByTestId('file-server-update')).toHaveTextContent(words)
    expect(screen.queryByTestId('file-server-update-download')).toBeNull()
  })

  it('leads to the new version where the server does not fetch it by itself', async () => {
    show(serversFixture(serverFixture({ update: updateFixture('by_hand') })))
    await userEvent.click(screen.getByTestId('file-server-update-download'))
    expect(await screen.findByRole('dialog')).toBeVisible()
  })

  describe('what only somebody at the server can do', () => {
    const opened: string[] = []
    const mailOf = async (button: string): Promise<URLSearchParams> => {
      await userEvent.click(screen.getByTestId(button))
      return new URL(opened.at(-1)!).searchParams
    }
    beforeEach(() => {
      opened.length = 0
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        opened.push(this.href)
      })
    })
    afterEach(() => vi.restoreAllMocks())

    it('is asked for in an e-mail that names the server and what it shares so far', async () => {
      show(serversFixture(serverFixture({ reading: null })))
      await userEvent.click(screen.getByTestId('file-server-kept'))
      const mail = await mailOf('file-server-ask-it-folders')
      expect(mail.get('subject')).toContain('SRV-BUERO')
      expect(mail.get('body')).toContain('So far: Projekte, Archiv\nWanted: ')
      expect(mail.get('body')).not.toContain('NAS')
    })

    it('is asked for of a server that is away or cannot read a folder, and the text can be copied', async () => {
      show(serversFixture(serverFixture({ connected: false }), serverFixture({ id: 'server-2', name: 'NAS', platform: 'linux', folders: [{ name: 'Archiv', saves: false, problem: 'unreachable' }] })))
      expect((await mailOf('file-server-ask-it-away')).get('subject')).toMatch(/cannot reach the server SRV-BUERO/)
      expect((await mailOf('file-server-ask-it-folder')).get('subject')).toMatch(/cannot read Archiv on NAS/)
      const { action } = vi.mocked(toast.success).mock.lastCall![1] as unknown as { action: { onClick: () => void } }
      action.onClick()
      await waitFor(async () => expect(await navigator.clipboard.readText()).toContain('cannot read the folder Archiv'))
    })
  })

  it('says what to do when it shares nothing yet', () => {
    show(serversFixture(serverFixture({ folders: [], reading: null })))
    expect(screen.getByTestId('file-server')).toHaveTextContent('Open the program on the server and choose the folders')
  })

  it('is disconnected only after a second yes, and stays in the list with its folders', async () => {
    const server = serverFixture({ links: [linked] })
    show(serversFixture(server))
    await userEvent.click(screen.getByTestId('file-server-disconnect'))
    const window = await screen.findByRole('dialog')
    expect(window).toHaveTextContent('1 folder keeps its project')
    expect(api.disconnectFileServer).not.toHaveBeenCalled()
    api.listFileServers.mockResolvedValue(serversFixture({ ...server, connected: false, signedOff: true }))
    await userEvent.click(within(window).getByRole('button', { name: 'Disconnect' }))
    expect(api.disconnectFileServer).toHaveBeenCalledExactlyOnceWith('server-1')
    expect(await screen.findByTestId('file-server-connect-again')).toBeVisible()
    expect(api.removeFileServer).not.toHaveBeenCalled()
  })

  it('is removed only once it is disconnected, and says what is forgotten with it', async () => {
    show(serversFixture(serverFixture({ connected: false, signedOff: true, links: [linked] })))
    await userEvent.click(screen.getByTestId('file-server-disconnect'))
    const window = await screen.findByRole('dialog', { name: 'Remove SRV-BUERO?' })
    expect(window).toHaveTextContent('It is forgotten which project its folder belongs to.')
    api.listFileServers.mockResolvedValue(serversFixture())
    await userEvent.click(within(window).getByRole('button', { name: 'Remove' }))
    expect(api.removeFileServer).toHaveBeenCalledExactlyOnceWith('server-1')
    expect(api.disconnectFileServer).not.toHaveBeenCalled()
    expect(await screen.findByText(/^No office server connected yet/)).toBeVisible()
  })
})

describe('matching folders and projects', () => {
  it('takes a folder out of its project only after a second yes', async () => {
    const other = { folder: PROJECT_FOLDERS[1].folder, projectId: PROJECTS[1].id, projectName: PROJECTS[1].name, missing: false }
    show(serversFixture(serverFixture({ links: [linked, other] })))
    await userEvent.click(screen.getByTestId('file-server-view-linked'))
    const takeOut = screen.getByRole('button', { name: 'Take 2024_017 Lindengasse out of Wohnhaus Lindengasse' })
    await userEvent.click(takeOut)
    const asked = await screen.findByRole('dialog', { name: 'Take 2024_017 Lindengasse out of the project?' })
    expect(asked).toHaveTextContent('Copies in the project and quotes in chats stay.')
    await userEvent.click(within(asked).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.unlinkServerFolder).not.toHaveBeenCalled()

    await userEvent.click(takeOut)
    api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ links: [other] })))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Take out of the project' }))
    expect(api.unlinkServerFolder).toHaveBeenCalledExactlyOnceWith(linked.projectId, { serverId: 'server-1', folder: linked.folder })
    await waitFor(() => expect(screen.getAllByTestId('file-server-link')).toHaveLength(1))
    expect(screen.getByTestId('file-server-link')).toHaveTextContent('Volksschule Mühlgasse')
  })

  it('has the likely projects chosen, and links them all with one press', async () => {
    show(serversFixture(serverFixture()))
    const all = await screen.findByTestId('file-server-link-all')
    await waitFor(() => expect(all).toHaveTextContent('Assign 3 folders'))
    expect(within(rowOf('Projekte/2024_017 Lindengasse')).getByTestId('file-server-project-choose')).toHaveTextContent('Wohnhaus Lindengasse')
    expect(within(rowOf('Projekte/2025_011 KIGA 1210')).getByTestId('file-server-project-choose')).toHaveTextContent('Choose project')
    const projectName = (id: string): string => PROJECTS.find((project) => project.id === id)!.name
    api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) => {
      api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ links: links.map((link) => ({ ...link, projectName: projectName(link.projectId), missing: false })) })))
      return Promise.resolve({ linked: links, failed: [] })
    })
    await userEvent.click(all)
    expect(await screen.findByTestId('file-server-ready')).toHaveTextContent('3 folders assigned')
    const ask = screen.getByTestId('file-server-first-question')
    expect(ask).toHaveFocus()
    expect(ask).toHaveAttribute('href', expect.stringMatching(/^\/app\/projects\/lindengasse\/chat\?new=1&ask=Which%20plans/))
    expect(api.linkServerFolders).toHaveBeenCalledOnce()
    const [server, links] = api.linkServerFolders.mock.calls[0]
    expect(server).toBe('server-1')
    expect(links).toHaveLength(3)
    expect(links).toContainEqual({ projectId: 'lindengasse', folder: 'Projekte/2024_017 Lindengasse' })
    expect(rowOf('Projekte/2025_011 KIGA 1210'), 'what is still open stays on screen').toBeVisible()
  })

  it('asks about a project that is only possible, and takes back what one press linked', async () => {
    show(serversFixture(serverFixture()))
    const all = await screen.findByTestId('file-server-link-all')
    const old = rowOf('Archiv/2014_006 Lindengasse Dachausbau')
    expect(within(old).getByTestId('file-server-project-choose'), 'a job that only shares a street name').toHaveTextContent('Choose project')
    const possible = within(rowOf('Projekte/2022_041 Lände')).getByTestId('file-server-project-choose')
    expect(possible).toHaveTextContent('Is it “Bürohaus Lände 3”?')
    expect(all, 'a question is no choice').toHaveTextContent('Assign 3 folders')
    await userEvent.click(possible)
    await userEvent.click((await screen.findAllByTestId('file-server-project-option'))[0])
    expect(possible).toHaveTextContent('Bürohaus Lände 3')
    expect(all).toHaveTextContent('Assign 4 folders')
    api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) => {
      api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ links: links.map((link) => ({ ...link, projectName: link.projectId, missing: false })) })))
      return Promise.resolve({ linked: links, failed: [] })
    })
    await userEvent.click(all)
    const undo = await screen.findByTestId('file-server-link-undo')
    api.listFileServers.mockResolvedValue(serversFixture(serverFixture()))
    await userEvent.click(undo)
    await waitFor(() => expect(api.unlinkServerFolder).toHaveBeenCalledTimes(4))
    expect(api.unlinkServerFolder).toHaveBeenCalledWith('lindengasse', { serverId: 'server-1', folder: 'Projekte/2024_017 Lindengasse' })
    await waitFor(() => expect(screen.queryByTestId('file-server-ready')).toBeNull())
    expect(screen.queryByTestId('file-server-link-all'), 'nothing is chosen again behind their back').toBeNull()
    expect(toast.success).toHaveBeenCalledWith('The 4 folders are out of their projects again.')
  })

  it('lists the projects of a year with their way, and the year itself only for who searches it', async () => {
    const year = folderToLink('Projekte/2024', { holds: 2 })
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: [], complete: true, folders: path === '' ? SHARED_FOLDERS.slice(0, 1) : [year, folderToLink('Projekte/2024/017 Haus Kogler'), folderToLink('Projekte/2024/018 Zubau')] })
    )
    show(serversFixture(serverFixture({ folders: [{ name: 'Projekte', saves: true, problem: null }] })))
    expect(await screen.findByText('017 Haus Kogler')).toBeVisible()
    expect(rowOf('Projekte/2024/017 Haus Kogler')).toHaveTextContent('2024 ·')
    expect(rowOf('Projekte/2024')).toBeUndefined()
    await userEvent.type(screen.getByRole('textbox', { name: 'Search folders or projects' }), '2024')
    expect(rowOf('Projekte/2024')).toHaveTextContent('holds 2 folders')
    await userEvent.click(within(rowOf('Projekte/2024')).getByTestId('file-server-project-choose'))
    await userEvent.click((await screen.findAllByTestId('file-server-project-option'))[0])
    expect(within(rowOf('Projekte/2024')).getByRole('status')).toHaveTextContent('Everyone in the project then sees all 2 folders in it.')
  })

  describe('a folder that holds many projects', () => {
    const whole = folderToLink('Büro/Projekte', { holds: 34 })
    const held = { folders: 34, files: 41_020, names: ['2024-07 Lindengasse', '2025-02 Schulzubau', '2023-11 Dachausbau', '2019-01 Altbau'] }
    beforeEach(() => {
      api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
        Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: [], complete: true, folders: path === '' ? [folderToLink('Büro')] : path === 'Büro' ? [whole, folderToLink('Büro/Vorlagen')] : [folderToLink('Büro/Projekte/2024-07 Lindengasse')] })
      )
      api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) =>
        Promise.resolve({ linked: links.filter(({ confirmed }) => confirmed), failed: links.filter(({ confirmed }) => !confirmed).map((one) => ({ ...one, reason: 'holds_projects', held })) })
      )
    })
    const choose = async (option: string): Promise<HTMLElement> => {
      show(serversFixture(serverFixture({ folders: [{ name: 'Büro', saves: true, problem: null }] })))
      await screen.findAllByTestId('file-server-folder')
      expect(rowOf(whole.folder)).toBeUndefined()
      await userEvent.type(screen.getByRole('textbox', { name: 'Search folders or projects' }), 'Projekte')
      await userEvent.click(within(rowOf(whole.folder)).getByTestId('file-server-project-choose'))
      await userEvent.click(option === 'new' ? screen.getByTestId('file-server-project-new') : screen.getAllByTestId('file-server-project-option')[0])
      await userEvent.click(screen.getByTestId('file-server-link-all'))
      return screen.findByRole('dialog')
    }

    it('is opened only after a yes to what it holds and who will read it', async () => {
      const question = await choose('known')
      expect(question).toHaveTextContent('“Projekte” seems to belong to several projects')
      expect(question).toHaveTextContent(`Everyone in “${PROJECTS[0].name}” could then read all 41,020 files in it, those of the other projects too.`)
      expect(api.linkServerFolders).toHaveBeenCalledExactlyOnceWith('server-1', [{ projectId: PROJECTS[0].id, folder: whole.folder }])
      await userEvent.click(within(question).getByTestId('server-folder-whole-confirm'))
      await waitFor(() => expect(api.linkServerFolders).toHaveBeenLastCalledWith('server-1', [{ projectId: PROJECTS[0].id, folder: whole.folder, confirmed: true }]))
      expect(await screen.findByTestId('file-server-ready')).toBeVisible()
    })

    it('stays closed after a no, and is no longer chosen', async () => {
      const question = await choose('known')
      await userEvent.click(within(question).getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(screen.queryByTestId('file-server-link-bar')).toBeNull())
      expect(api.linkServerFolders).toHaveBeenCalledOnce()
      expect(toast.error).not.toHaveBeenCalled()
    })

    it('leads to the folders in it instead, and leaves no empty project behind', async () => {
      const question = await choose('new')
      await userEvent.click(within(question).getByTestId('server-folder-whole-inside'))
      await waitFor(() => expect(rowOf('Büro/Projekte/2024-07 Lindengasse')).toBeVisible())
      expect(lifecycle.deleteEmptyProject).toHaveBeenCalledExactlyOnceWith('made-Projekte', 'Projekte')
      expect(api.linkServerFolders).toHaveBeenCalledOnce()
    })

    it('is pointed out where it is linked already', async () => {
      const [one, other] = PROJECTS
      show(serversFixture(serverFixture({ links: [linked, { folder: 'Projekte', projectId: other.id, projectName: other.name, missing: false }, { folder: 'Archiv', projectId: one.id, projectName: one.name, missing: false }] })))
      await userEvent.click(screen.getByTestId('file-server-view-linked'))
      expect(screen.getAllByTestId('file-server-link-opens').map(({ textContent }) => textContent)).toEqual([
        `Everyone in “${other.name}” also sees the folders of ${one.name}.`,
        `This is a whole shared folder. Everyone in “${one.name}” sees everything in it.`,
      ])
    })
  })

  it('leaves one out and takes another project for one, before anything is linked', async () => {
    show(serversFixture(serverFixture()))
    await waitFor(() => expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('3'))
    await userEvent.click(within(rowOf('Projekte/2023_009 VS Mühlgasse')).getByTestId('file-server-project-choose'))
    const none = await screen.findByTestId('file-server-project-none')
    expect(screen.getAllByRole('option')[0]).toBe(none)
    await userEvent.click(none)
    expect(within(rowOf('Projekte/2023_009 VS Mühlgasse')).getByTestId('file-server-project-choose')).toHaveTextContent('Choose project')
    await userEvent.click(within(rowOf('Projekte/2025_011 KIGA 1210')).getByTestId('file-server-project-choose'))
    await userEvent.type(await screen.findByPlaceholderText('Search project'), 'stamm{Enter}')
    expect(within(rowOf('Projekte/2025_011 KIGA 1210')).getByTestId('file-server-project-choose')).toHaveTextContent('Kindergarten Stammersdorf')
    expect(api.linkServerFolders).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    await waitFor(() => expect(api.linkServerFolders).toHaveBeenCalledOnce())
    const links: FolderLink[] = api.linkServerFolders.mock.calls[0][1]
    expect(links).toHaveLength(3)
    expect(links).toContainEqual({ projectId: 'stammersdorf', folder: 'Projekte/2025_011 KIGA 1210' })
    expect(links.map(({ folder }) => folder)).not.toContain('Projekte/2023_009 VS Mühlgasse')
  })

  it('has the matched folders on top, then what was worked on last, and finds by project name', async () => {
    show(serversFixture(serverFixture()))
    await screen.findByTestId('file-server-link-all')
    const names = () => screen.getAllByTestId('file-server-folder').map((row) => row.dataset.folder)
    expect(names().slice(3)).toEqual(['Projekte/2025_011 KIGA 1210', 'Projekte/2022_041 Lände', 'Projekte/2021_002 Zubau Hietzing', 'Archiv/2014_006 Lindengasse Dachausbau', 'Archiv/2009_013 Pfarrhof', 'Projekte/_Vorlagen'])
    await userEvent.type(screen.getByRole('textbox', { name: 'Search folders or projects' }), 'volksschule')
    expect(names()).toEqual(['Projekte/2023_009 VS Mühlgasse'])
    expect(screen.getByTestId('file-server-link-all'), 'the search changes nothing about what is linked').toHaveTextContent('3')
    expect(screen.getByTestId('file-server-link-unseen')).toHaveTextContent('Also included, not visible right now (2):')
    await userEvent.click(screen.getByTestId('file-server-link-show-all'))
    expect(names()).toHaveLength(9)
    expect(screen.queryByTestId('file-server-link-unseen')).toBeNull()
  })

  it('makes a project of the folder’s name when nobody has one for it, once, and links it', async () => {
    projects.listProjects.mockResolvedValue([])
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: [], complete: true, folders: path === '' ? SHARED_FOLDERS.slice(0, 1) : [folderToLink('Projekte/2026_002 Musikschule'), folderToLink('Projekte/2026_004 EFH Hofer')] })
    )
    api.linkServerFolders.mockRejectedValueOnce(new Error('down'))
    show(serversFixture(serverFixture()))
    await userEvent.click(within(await screen.findByText('2026_002 Musikschule').then((name) => name.closest('li')!)).getByTestId('file-server-project-choose'))
    await userEvent.click(await screen.findByTestId('file-server-project-new'))
    expect(projects.createProject).not.toHaveBeenCalled()
    const all = screen.getByTestId('file-server-link-all')
    expect(all).toHaveTextContent(/^Create 1 project(?!,)/)

    await userEvent.click(all)
    expect(await within(rowOf('Projekte/2026_002 Musikschule')).findByRole('alert')).toHaveTextContent('The folder could not be assigned.')
    expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('Assign 1 folder')
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await screen.findByTestId('file-server-ready')).toHaveTextContent('Folder assigned')
    expect(projects.createProject.mock.calls).toEqual([['2026_002 Musikschule']])
    expect(router.refresh, 'the list of projects beside it').toHaveBeenCalled()
    expect(api.linkServerFolders).toHaveBeenLastCalledWith('server-1', [{ projectId: 'made-2026_002 Musikschule', folder: 'Projekte/2026_002 Musikschule' }])
  })

  it('names a folder the program may not look into', async () => {
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: path === '' ? [] : ['Personal', 'Honorar'], complete: true, folders: path === '' ? SHARED_FOLDERS.slice(0, 1) : MANY_FOLDERS })
    )
    show(serversFixture(serverFixture()))
    expect(await screen.findByText(/^“Personal” and 1 more folder are missing here/)).toBeVisible()
  })

  it('takes a project an earlier try made whose answer was lost, and says which could not be made', async () => {
    projects.createProject.mockRejectedValue(new Error('down'))
    show(serversFixture(serverFixture()))
    await userEvent.click(within(await waitFor(() => rowOf('Projekte/2021_002 Zubau Hietzing'))).getByTestId('file-server-project-choose'))
    await userEvent.click(await screen.findByTestId('file-server-project-new'))
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await within(rowOf('Projekte/2021_002 Zubau Hietzing')).findByRole('alert')).toHaveTextContent('The project could not be created.')
    expect(api.linkServerFolders.mock.calls[0][1]).toHaveLength(3)

    projects.listProjects.mockResolvedValue([...PROJECTS, { id: 'lost', name: '2021_002 Zubau Hietzing' }])
    api.linkServerFolders.mockClear()
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    await waitFor(() => expect(api.linkServerFolders.mock.calls[0][1]).toContainEqual({ projectId: 'lost', folder: 'Projekte/2021_002 Zubau Hietzing' }))
    expect(projects.createProject).toHaveBeenCalledOnce()
  })

  const linksAsAsked = (): void => {
    api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) => {
      api.listFileServers.mockResolvedValue(serversFixture(serverFixture({ links: links.map((link) => ({ ...link, projectName: link.projectId, missing: false })) })))
      return Promise.resolve({ linked: links, failed: [] })
    })
  }

  it('makes projects folder by folder, only of what was worked on lately, and deletes the new ones when that is taken back', async () => {
    api.listFoldersToLink.mockImplementation((_server: string, path: string) =>
      Promise.resolve({ serverId: 'server-1', serverName: 'SRV-BUERO', path, missing: [], files: [], complete: true, folders: path === '' ? SHARED_FOLDERS.slice(0, 1) : MANY_FOLDERS })
    )
    show(serversFixture(serverFixture()))
    const lately = await screen.findByRole('region', { name: 'Worked on lately' })
    expect(screen.getByTestId('file-server-link-all'), 'nothing new is chosen for them').not.toHaveTextContent('Create')
    const recent = within(lately).getAllByTestId('file-server-folder').map((row) => row.dataset.folder!)
    expect(recent).toHaveLength(9)
    expect(recent).not.toContain('Projekte/Buchhaltung')
    const [first, second] = recent
    const picks = async (folder: string, option: string): Promise<void> => {
      await userEvent.click(within(rowOf(folder)).getByTestId('file-server-project-choose'))
      await userEvent.click(await screen.findByTestId(option))
    }
    await picks(first, 'file-server-project-new')
    await picks(second, 'file-server-project-new')
    expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('Create 2 projects, assign 3 folders')
    expect(screen.getByTestId('file-server-link-bar')).toHaveTextContent('At first only you and the administrators can look into the new projects.')
    await picks(second, 'file-server-project-none')
    expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('Create 1 project, assign 3 folders')

    linksAsAsked()
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    await userEvent.click(await screen.findByTestId('file-server-link-undo'))
    const name = first.split('/').at(-1)!
    await waitFor(() => expect(lifecycle.deleteEmptyProject.mock.calls).toEqual([[`made-${name}`, name]]))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The 4 folders are out of their projects again. The new project is deleted.'))
  })

  it('says so when a new project stays, because something is in it by now', async () => {
    lifecycle.deleteEmptyProject.mockRejectedValue(new Error('project-not-empty'))
    linksAsAsked()
    show(serversFixture(serverFixture()))
    await userEvent.click(within(await waitFor(() => rowOf('Projekte/2021_002 Zubau Hietzing'))).getByTestId('file-server-project-choose'))
    await userEvent.click(await screen.findByTestId('file-server-project-new'))
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    await userEvent.click(await screen.findByTestId('file-server-link-undo'))
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('1 new project could not be deleted, for example because something is in it already.'))
  })

  it('keeps the choice of a folder that could not be linked, and says which', async () => {
    const refused = ({ projectId }: FolderLink): boolean => projectId === 'muehlgasse'
    api.linkServerFolders.mockImplementation((_server: string, links: FolderLink[]) =>
      Promise.resolve({ linked: links.filter((link) => !refused(link)), failed: links.filter(refused).map((link) => ({ ...link, reason: 'folder_gone' })) })
    )
    show(serversFixture(serverFixture()))
    await waitFor(() => expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('3'))
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await within(rowOf('Projekte/2023_009 VS Mühlgasse')).findByRole('alert')).toBeVisible()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('keeps every choice when the whole request fails', async () => {
    api.linkServerFolders.mockRejectedValue(new Error('down'))
    show(serversFixture(serverFixture()))
    await waitFor(() => expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('3'))
    await userEvent.click(screen.getByTestId('file-server-link-all'))
    expect(await within(rowOf('Projekte/2023_009 VS Mühlgasse')).findByRole('alert')).toBeVisible()
    expect(screen.getByTestId('file-server-link-all')).toHaveTextContent('3')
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
    expect(await screen.findByText(/^No office server connected yet/)).toBeVisible()
  })
})

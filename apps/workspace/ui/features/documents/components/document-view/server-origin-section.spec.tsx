import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'

const api = vi.hoisted(() => ({ findServerFile: vi.fn(), keepServerFiles: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'
import type { ServerOrigin } from '@/lib/file-server/wire'
import { useServerOrigin } from '../../hooks/use-server-origin'
import { ServerOriginSection } from './server-origin-section'

const AT = '/server/2024_017 Lindengasse/Pläne/S-101_D.pdf'
const origin: ServerOrigin = {
  serverName: 'SRV-BUERO',
  path: 'Projekte/2024_017 Lindengasse/Pläne/S-101_D.pdf',
  at: AT,
  modified: '2026-12-02T08:00:00.000Z',
  keptAt: '2026-12-28T12:00:00.000Z',
  keptBy: 'u1',
  versionId: null,
}
const onTaken = vi.fn()

function Details({ mayTake = true }: { mayTake?: boolean }) {
  const now = useServerOrigin('p1', 'd1', onTaken)
  return now ? <ServerOriginSection {...now} folderHref="/folder" mayTake={mayTake} /> : now === null ? <p>came another way</p> : null
}
const answers = (serverOrigin: ServerOrigin | null, status = 200) => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ id: 'd1', serverOrigin }, { status }))))
const onServer = (newer: boolean, documentId = 'd1') => api.findServerFile.mockResolvedValue({ path: AT, kind: 'file', modified: '2026-12-20T08:00:00.000Z', in_project: { document_id: documentId, newer } })

beforeEach(() => {
  vi.clearAllMocks()
  answers(origin)
  onServer(false)
})

describe('where a filed document came from', () => {
  it('leads to its folder on the server, and says that nothing changed there', async () => {
    render(<Details />)
    expect(await screen.findByText(/unchanged on the server/)).toBeVisible()
    expect(screen.getByRole('link', { name: origin.path })).toHaveAttribute('href', '/folder')
    expect(screen.queryByTestId('server-origin-newer')).toBeNull()
  })

  it('offers the newer state, and takes it with one press', async () => {
    onServer(true)
    api.keepServerFiles.mockResolvedValue({ files: [{ path: AT, name: 'S-101_D.pdf', status: 'new_version', documentId: 'd1' }] })
    render(<Details />)
    await userEvent.click(await screen.findByTestId('server-origin-take'))
    expect(api.keepServerFiles).toHaveBeenCalledWith('p1', { paths: [AT] })
    await waitFor(() => expect(onTaken).toHaveBeenCalledTimes(1))
  })

  it('says it did not work, and offers it again', async () => {
    onServer(true)
    api.keepServerFiles.mockResolvedValue({ files: [{ path: AT, name: 'S-101_D.pdf', status: 'failed', documentId: null }] })
    render(<Details />)
    await userEvent.click(await screen.findByTestId('server-origin-take'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
    expect(onTaken).not.toHaveBeenCalled()
    expect(screen.getByTestId('server-origin-take')).toBeVisible()
  })

  it('tells who only reads of the newer state, without the button', async () => {
    onServer(true)
    render(<Details mayTake={false} />)
    expect(await screen.findByTestId('server-origin-newer')).toBeVisible()
    expect(screen.queryByTestId('server-origin-take')).toBeNull()
  })

  it.each([
    ['is away', () => api.findServerFile.mockRejectedValue(new Error('away'))],
    ['has the file filed as another document', () => onServer(true, 'd2')],
    ['has it no more', () => api.findServerFile.mockResolvedValue(null)],
  ])('claims nothing about a server that %s', async (_, arrange) => {
    arrange()
    render(<Details />)
    expect(await screen.findByTestId('server-origin')).toHaveTextContent(/filed on/)
    expect(screen.queryByTestId('server-origin-newer')).toBeNull()
  })

  it('asks nothing where the person cannot look there', async () => {
    answers({ ...origin, at: null })
    render(<Details />)
    await screen.findByTestId('server-origin')
    expect(api.findServerFile).not.toHaveBeenCalled()
  })

  it.each([
    ['came another way', null, 200],
    ['cannot be read', origin, 500],
  ])('makes room for what is known of a document that %s', async (_, body, status) => {
    answers(body, status)
    render(<Details />)
    expect(await screen.findByText('came another way')).toBeVisible()
  })
})

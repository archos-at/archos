import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'

const api = vi.hoisted(() => ({ askServerOrigin: vi.fn(), fileIntoProject: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'
import type { ServerOrigin, ServerStanding } from '@/lib/file-server/wire'
import { useServerOrigin } from '../../hooks/use-server-origin'
import { ServerOriginSection } from './server-origin-section'

const AT = '/server/2024_017 Lindengasse/Pläne/S-101_D.pdf'
const LATER = '/server/2024_017 Lindengasse/Einreichung/S-101_D.pdf'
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

function Details({ mayTake = true, plan = true }: { mayTake?: boolean; plan?: boolean }) {
  const now = useServerOrigin('p1', { id: 'd1', filename: 'S-101_D.pdf' }, onTaken)
  if (now === undefined) return null
  return now ? <ServerOriginSection {...now} projectId="p1" documentId="d1" documentName="S-101_D.pdf" mayTake={mayTake} mayHaveSuccessor={plan} planDate={null} /> : <p>nothing to say</p>
}
const known = (serverOrigin: ServerOrigin | null, serverLinked = true, status = 200) => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ id: 'd1', serverOrigin, serverLinked }, { status }))))
const answers = (over: Partial<ServerStanding> = {}, from: ServerOrigin | null = origin) =>
  api.askServerOrigin.mockResolvedValue({ origin: from, standing: from && { state: 'same', modified: '2026-12-20T08:00:00.000Z', likely: null, ...over } })
const state = (name: string) => waitFor(() => expect(screen.getByTestId('server-origin-state')).toHaveAttribute('data-state', name))

beforeEach(() => {
  vi.clearAllMocks()
  known(origin)
  answers()
  api.fileIntoProject.mockResolvedValue({ files: [{ path: AT, name: 'S-101_D.pdf', status: 'new_version', documentId: 'd1' }] })
})

describe('a document and the file on the office’s server', () => {
  it('says that both are the same, and leads to the folder there', async () => {
    render(<Details />)
    await state('same')
    expect(screen.getByRole('status')).toHaveTextContent('This file is unchanged on the server')
    expect(screen.getByRole('link', { name: origin.path })).toHaveAttribute('href', '/app/projects/p1/files/server/2024_017%20Lindengasse/Pl%C3%A4ne')
    expect(screen.queryByTestId('server-origin-take')).toBeNull()
  })

  it('shows one that came another way and was found there', async () => {
    known(null)
    answers({}, { ...origin, keptBy: 'recognised' })
    render(<Details plan={false} />)
    await state('same')
    expect(screen.getByRole('link', { name: origin.path })).toBeVisible()
  })

  it('offers the newer state, and takes it with one press as the next version of this document', async () => {
    answers({ state: 'newer' })
    render(<Details />)
    const take = await screen.findByRole('button', { name: 'Update the copy' })
    expect(screen.getByRole('status')).toHaveTextContent('Newer on the server, from')
    expect(screen.getByText('The current one stays as an earlier revision.')).toBeVisible()
    await userEvent.click(take)
    expect(api.fileIntoProject).toHaveBeenCalledWith('p1', { paths: [AT], documentId: 'd1' })
    await waitFor(() => expect(onTaken).toHaveBeenCalledTimes(1))
    expect(api.askServerOrigin).toHaveBeenCalledTimes(2)
  })

  it('offers the later file of the same name where the file is gone, and says in which folder', async () => {
    answers({ state: 'gone', modified: null, likely: { path: LATER, modified: '2026-12-20T08:00:00.000Z', newer: true } })
    render(<Details />)
    expect(await screen.findByTestId('server-origin-likely')).toHaveTextContent('“Einreichung”')
    expect(screen.getByTestId('server-origin-likely').getAttribute('href')).toMatch(/Einreichung\/S-101_D\.pdf\?seenFrom=d1$/)
    expect(screen.queryByRole('link', { name: origin.path })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Take as new revision' }))
    expect(api.fileIntoProject).toHaveBeenCalledWith('p1', { paths: [LATER], documentId: 'd1' })
  })

  it.each(['same', 'behind', 'gone'] as const)('shows a later file of the same name beside one that is %s, and claims and offers nothing', async (name) => {
    answers({ state: name, likely: { path: LATER, modified: '2026-12-20T08:00:00.000Z', newer: false } })
    render(<Details />)
    expect(await screen.findByTestId('server-origin-likely')).toHaveTextContent('“Einreichung”')
    await state(name === 'gone' ? 'gone' : 'known')
    expect(screen.queryByText('This file is unchanged on the server')).toBeNull()
    expect(screen.queryByTestId('server-origin-take')).toBeNull()
  })

  it('says that another state lies there when nobody can say which is newer, with the way to look and nothing to press', async () => {
    answers({ state: 'differs', modified: '2026-11-19T08:00:00.000Z' })
    render(<Details />)
    await state('differs')
    expect(screen.getByRole('status')).toHaveTextContent(/A different file is on the server, from .*2026/)
    expect(screen.getByRole('link', { name: origin.path })).toHaveAttribute('href', expect.stringContaining('/files/server/'))
    expect(screen.queryByTestId('server-origin-take')).toBeNull()
  })

  it.each(['behind', 'gone'] as const)('offers nothing for one that is %s', async (name) => {
    answers({ state: name })
    render(<Details />)
    await state(name)
    expect(screen.queryByTestId('server-origin-take')).toBeNull()
  })

  it('says it did not work, and offers it again', async () => {
    answers({ state: 'newer' })
    api.fileIntoProject.mockResolvedValue({ files: [{ path: AT, name: 'S-101_D.pdf', status: 'failed', documentId: null }] })
    render(<Details />)
    await userEvent.click(await screen.findByTestId('server-origin-take'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
    expect(onTaken).not.toHaveBeenCalled()
    expect(screen.getByTestId('server-origin-take')).toBeVisible()
  })

  it('tells who only reads of the newer state, without the button', async () => {
    answers({ state: 'newer' })
    render(<Details mayTake={false} />)
    await state('newer')
    expect(screen.queryByTestId('server-origin-take')).toBeNull()
    expect(screen.queryByText('The current one stays as an earlier revision.')).toBeNull()
  })

  it.each([
    ['is away', () => api.askServerOrigin.mockRejectedValue(new Error('away'))],
    ['cannot say', () => api.askServerOrigin.mockResolvedValue({ origin, standing: null })],
  ])('claims nothing about a server that %s', async (_, arrange) => {
    arrange()
    render(<Details />)
    await waitFor(() => expect(api.askServerOrigin).toHaveBeenCalled())
    await state('known')
    expect(screen.getByRole('status')).toHaveTextContent('As of')
  })

  it('shows what is called alike on the server instead of sending the question to the chat', async () => {
    known(null)
    api.askServerOrigin.mockResolvedValue({ origin: null, standing: null, alike: [{ path: '/server/L/LG12_ELT_EG_Elektroplan.pdf', modified: '2026-12-01T08:00:00.000Z', newer: false, differs: true }] })
    render(<Details />)
    expect(await screen.findByRole('link', { name: /LG12_ELT_EG_Elektroplan\.pdf, from .*2026/ })).toHaveAttribute('href', '/app/projects/p1/files/server/L/LG12_ELT_EG_Elektroplan.pdf?seenFrom=d1')
    expect(screen.queryByTestId('server-origin-ask')).toBeNull()
    expect(screen.queryByTestId('server-origin-take')).toBeNull()
  })

  it('names a file that may be the next state, and never says there is nothing newer', async () => {
    known(null)
    const path = '/server/L/Fire concept_v2.pdf'
    api.askServerOrigin.mockResolvedValue({ origin: null, standing: null, sawEveryAlike: true, alike: [{ path, modified: '2025-03-01T08:00:00.000Z', newer: false, perhapsNewer: true, differs: true }] })
    render(<Details />)
    api.fileIntoProject.mockResolvedValue({ files: [{ path, name: 'Fire concept_v2.pdf', status: 'new_version', documentId: 'd2' }] })
    expect(await screen.findByText('The server may have a newer revision:')).toBeVisible()
    await userEvent.click(screen.getByTestId('server-origin-take'))
    expect(api.fileIntoProject).toHaveBeenCalledWith('p1', { paths: [path], documentId: 'd1' })
    await waitFor(() => expect(router.push, 'opens the new state at once').toHaveBeenCalledWith('/app/projects/p1/files?doc=d2'))
  })

  it('takes the later index of a plan that was uploaded by hand', async () => {
    known(null)
    const path = '/server/L/LG12_EG_Index_D.pdf'
    api.askServerOrigin.mockResolvedValue({ origin: null, standing: null, alike: [{ path, modified: '2026-12-20T08:00:00.000Z', newer: true, differs: true }] })
    render(<Details />)
    expect(await screen.findByText('The server has a newer index')).toBeVisible()
    await userEvent.click(screen.getByTestId('server-origin-take'))
    expect(api.fileIntoProject).toHaveBeenCalledWith('p1', { paths: [path], documentId: 'd1' })
  })

  it.each([origin, null])('says that the server is away, and sends nobody to the chat for it', async (from) => {
    known(from)
    api.askServerOrigin.mockResolvedValue({ origin: from, standing: null, away: true })
    render(<Details />)
    expect(await screen.findByTestId('server-origin-away')).toHaveTextContent('not reachable just now')
    expect(screen.queryByTestId('server-origin-ask')).toBeNull()
  })

  it('asks nothing where the person cannot look there', async () => {
    known({ ...origin, at: null }, false)
    render(<Details />)
    await state('known')
    expect(api.askServerOrigin).not.toHaveBeenCalled()
    expect(screen.queryByTestId('server-origin-ask')).toBeNull()
  })

  it('has the question for a newer state ready in the chat, for a plan only', async () => {
    known(null)
    answers({}, null)
    const { unmount } = render(<Details />)
    const ask = await screen.findByTestId('server-origin-ask')
    expect(decodeURIComponent(ask.getAttribute('href')!)).toBe('/app/projects/p1/chat?new=1&ask=Is there a newer revision of “S-101_D.pdf” on the office server?')
    unmount()
    render(<Details plan={false} />)
    await waitFor(() => expect(api.askServerOrigin).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId('server-origin')).toBeNull()
  })

  it.each([
    ['came another way', null, 200],
    ['cannot be read', origin, 500],
  ])('makes room for what is known of a document that %s', async (_, body, status) => {
    known(body, false, status)
    render(<Details />)
    expect(await screen.findByText('nothing to say')).toBeVisible()
  })
})

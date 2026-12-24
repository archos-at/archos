import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { server } from '@/mocks/server'
import type { RoomEvent } from '@/lib/annotations/room-types'
import type { PageView } from '@/lib/pages/page-wire'
import { __resetRealtimeConnection } from '@/features/realtime/connection'
import { createdPage } from '../../hooks/new-page.fixtures'
import { PageDocument } from './page-document'

vi.mock('next/navigation', () => ({ usePathname: () => '/app/projects/proj-1/files', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Anna Maier' } }) }))
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates: vi.fn().mockResolvedValue([]) }))

const PAGE = '00000000-0000-4000-8000-000000000001'
const PARENT = '00000000-0000-4000-8000-000000000002'
const actor = { peerId: null, userId: 'user_other', name: 'Ben Huber', kind: 'person' } as const

class Stream {
  static open: Stream | null = null
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((event: MessageEvent<string>) => void) | null = null
  constructor() {
    Stream.open = this
    queueMicrotask(() => this.onopen?.())
  }
  close = (): void => undefined
}

const tell = (event: RoomEvent): Promise<void> =>
  act(async () => Stream.open?.onmessage?.({ data: JSON.stringify({ kind: 'event', ch: `doc:${PAGE}`, event }) } as MessageEvent<string>))
const binned = (documentId: string | null): RoomEvent => ({ kind: 'bin.changed', state: 'binned', documentId, actor })

const shelf = { has: true, restored: [] as string[], refuses: null as { status: number; details?: unknown } | null }

async function open(over: Partial<PageView> = {}): Promise<void> {
  const page = createdPage({ id: PAGE, title: 'Protokoll', markdown: 'Der Rohbau beginnt im Mai.\n', ...over })
  server.use(
    http.get(`/api/documents/${PAGE}/page`, () => (shelf.has ? HttpResponse.json({ page }) : HttpResponse.json({ error: 'Not found' }, { status: 404 }))),
    http.post('/api/documents/:id/restore', ({ params }) => {
      if (shelf.refuses) return HttpResponse.json({ error: 'no', details: shelf.refuses.details }, { status: shelf.refuses.status })
      shelf.restored.push(String(params.id))
      shelf.has = true
      return HttpResponse.json({ documentId: params.id, folderId: null, restoredTo: 'original', subpages: 0 })
    })
  )
  render(
    <I18nProvider initialLocale="de">
      <PageDocument documentId={PAGE} openDocument={vi.fn()} />
    </I18nProvider>
  )
  await screen.findByText('Der Rohbau beginnt im Mai.')
  await waitFor(() => expect(Stream.open).not.toBeNull())
}

const isWritable = (): boolean => screen.getByText('Der Rohbau beginnt im Mai.').closest('.ProseMirror')?.getAttribute('contenteditable') === 'true'
const goesToBin = async (documentId: string | null): Promise<void> => {
  shelf.has = false
  await tell(binned(documentId))
}

beforeEach(() => {
  Object.assign(shelf, { has: true, restored: [], refuses: null })
  Stream.open = null
  vi.stubGlobal('EventSource', Stream)
})
afterEach(() => {
  cleanup()
  __resetRealtimeConnection()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a page that goes to the bin while someone has it open', () => {
  it('says so at once, keeps what they were reading and takes no more words', async () => {
    await open()
    expect(isWritable()).toBe(true)
    await goesToBin(PAGE)
    expect(screen.getByTestId('page-in-bin')).toHaveTextContent('Ben Huber hat diese Seite in den Papierkorb gelegt.')
    await waitFor(() => expect(isWritable()).toBe(false))
  })

  it('comes back through the notice, and is written on as before', async () => {
    await open()
    await goesToBin(PAGE)
    await userEvent.click(screen.getByRole('button', { name: 'Wiederherstellen' }))
    await waitFor(() => expect(screen.queryByTestId('page-in-bin')).not.toBeInTheDocument())
    expect(shelf.restored).toEqual([PAGE])
    expect(isWritable()).toBe(true)
  })

  it('comes back when someone else restores it', async () => {
    await open()
    await goesToBin(PAGE)
    shelf.has = true
    await tell({ kind: 'bin.changed', state: 'restored', documentId: null, actor })
    await waitFor(() => expect(screen.queryByTestId('page-in-bin')).not.toBeInTheDocument())
    expect(isWritable()).toBe(true)
  })

  it('that went along with the page it lies in is restored with that page', async () => {
    await open()
    await goesToBin(PARENT)
    expect(screen.getByTestId('page-in-bin')).toHaveTextContent('Ben Huber hat die Seite, in der diese liegt, in den Papierkorb gelegt.')
    await userEvent.click(screen.getByRole('button', { name: 'Wiederherstellen' }))
    await waitFor(() => expect(shelf.restored).toEqual([PARENT]))
  })

  it('is offered back to no one who may only read it, and not where its folder went', async () => {
    await open({ mayEdit: false })
    await goesToBin(PAGE)
    expect(screen.getByTestId('page-in-bin')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Wiederherstellen' })).not.toBeInTheDocument()
    cleanup()
    shelf.has = true
    await open()
    await goesToBin(null)
    expect(screen.getByTestId('page-in-bin')).toHaveTextContent('Ben Huber hat den Ordner dieser Seite in den Papierkorb gelegt.')
    expect(screen.queryByRole('button', { name: 'Wiederherstellen' })).not.toBeInTheDocument()
  })

  it.each([
    [403, 'Diese Seite können Sie nicht wiederherstellen. Bitten Sie jemanden, der alle Seiten darin bearbeiten darf.', undefined],
    [409, 'Stellen Sie zuerst im Papierkorb den Ordner „Verträge“ wieder her. Er bestimmt, wer diese Seite oder eine darin sehen darf.', { reason: 'restore-folder-first', folderName: 'Verträge' }],
    [500, 'Die Seite konnte nicht wiederhergestellt werden. Sie finden sie im Papierkorb.', undefined],
  ])('says why it stays there when the server answers %i', async (status, words, details) => {
    const failed = vi.spyOn(toast, 'error')
    await open()
    await goesToBin(PAGE)
    shelf.refuses = { status, details }
    await userEvent.click(screen.getByRole('button', { name: 'Wiederherstellen' }))
    await waitFor(() => expect(failed).toHaveBeenCalledWith(words))
    expect(screen.getByTestId('page-in-bin')).toBeInTheDocument()
  })

  it('that is back already when the button is pressed simply opens again', async () => {
    await open()
    await goesToBin(PAGE)
    shelf.has = true
    shelf.refuses = { status: 409, details: { reason: 'document-not-in-bin' } }
    await userEvent.click(screen.getByRole('button', { name: 'Wiederherstellen' }))
    await waitFor(() => expect(screen.queryByTestId('page-in-bin')).not.toBeInTheDocument())
  })

  it('is noticed on the next look where no message arrived', async () => {
    await open()
    shelf.has = false
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(screen.getByTestId('page-in-bin')).toHaveTextContent('Diese Seite wurde gelöscht oder ist für Sie nicht mehr freigegeben.'))
    shelf.has = true
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(screen.queryByTestId('page-in-bin')).not.toBeInTheDocument())
  })
})

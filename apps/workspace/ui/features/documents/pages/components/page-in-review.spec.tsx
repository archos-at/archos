import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/core'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { server } from '@/mocks/server'
import type { RoomEvent } from '@/lib/annotations/room-types'
import { __resetRealtimeConnection } from '@/features/realtime/connection'
import { createdPage } from '../../hooks/new-page.fixtures'
import { PageDocument } from './page-document'

vi.mock('next/navigation', () => ({ usePathname: () => '/app/projects/proj-1/files', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Anna Maier' } }) }))
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates: vi.fn().mockResolvedValue([]) }))

const PAGE = '00000000-0000-4000-8000-000000000001'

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

const shelf = { isInReview: false, markdown: '' }

const turnsReview = async (isInReview: boolean): Promise<void> => {
  shelf.isInReview = isInReview
  await tell({ kind: 'standing.changed' })
}

const types = (words: string): void =>
  act(() => {
    const { editor } = screen.getByTestId('page-body') as HTMLElement & { editor: Editor }
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, words)
  })

beforeEach(async () => {
  Object.assign(shelf, { isInReview: false, markdown: 'Der Rohbau beginnt im Mai.\n' })
  Stream.open = null
  vi.stubGlobal('EventSource', Stream)
  server.use(
    http.get(`/api/documents/${PAGE}/page`, () =>
      HttpResponse.json({ page: createdPage({ id: PAGE, title: 'Protokoll', markdown: shelf.markdown, contentHash: shelf.markdown, mayEdit: !shelf.isInReview, standing: shelf.isInReview ? 'in_review' : 'settled' }) })
    ),
    http.put(`/api/documents/${PAGE}/page`, async ({ request }) => {
      if (shelf.isInReview) return HttpResponse.json({ error: 'In review', details: { reason: 'in-review' } }, { status: 409 })
      shelf.markdown = ((await request.json()) as { markdown: string }).markdown
      return HttpResponse.json({ saved: createdPage({ id: PAGE, contentHash: shelf.markdown, standing: 'typing' }) })
    })
  )
  render(
    <I18nProvider initialLocale="de">
      <PageDocument documentId={PAGE} openDocument={vi.fn()} />
    </I18nProvider>
  )
  await screen.findByText('Der Rohbau beginnt im Mai.')
  await waitFor(() => expect(Stream.open).not.toBeNull())
})
afterEach(() => {
  cleanup()
  __resetRealtimeConnection()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a page that is handed in for review while someone writes on it', () => {
  it('says that their last words are kept, and saves them once the review ends', async () => {
    types(' Das Gerüst steht.')
    await turnsReview(true)
    await waitFor(() => expect(screen.getByTestId('page-saving')).toHaveTextContent('Diese Seite ist in Prüfung. Ihre letzten Worte bleiben hier und werden danach gespeichert.'))
    expect(screen.getByText(/Das Gerüst steht/).closest('.ProseMirror')).toHaveAttribute('contenteditable', 'false')
    expect(shelf.markdown).not.toContain('Gerüst')
    await turnsReview(false)
    await waitFor(() => expect(shelf.markdown).toContain('Das Gerüst steht.'))
    await waitFor(() => expect(screen.getByTestId('page-saving')).toHaveTextContent('Gespeichert'))
  })

  it('says only that it is in review where nothing is left to save', async () => {
    await turnsReview(true)
    await waitFor(() => expect(screen.getByTestId('page-saving')).toHaveTextContent('Diese Seite ist in Prüfung. Nach der Prüfung können Sie sie wieder bearbeiten.'))
  })
})

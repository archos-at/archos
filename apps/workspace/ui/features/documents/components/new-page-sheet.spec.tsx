import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { server } from '@/mocks/server'
import type { PageView } from '@/lib/pages/page-wire'
import { createdPage, pageRoute } from '../hooks/new-page.fixtures'
import { useNewPage } from '../hooks/use-new-page'
import { toFileItem } from '../lib/file-item'
import { newPageGivenUp, takeTypedAhead } from '../pages/lib/new-page-opening'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { NewPageSheet } from './new-page-sheet'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
const media = vi.hoisted(() => ({ phone: false }))
const back = vi.hoisted(() => ({ press: null as (() => boolean) | null }))
const address = vi.hoisted(() => ({ query: '' }))
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useSearchParams: () => new URLSearchParams(address.query) }))
vi.mock('@/shared/navigation/layer-steps', () => ({
  openLayer: (close: () => boolean) => {
    back.press = close
    return () => void (back.press = null)
  },
}))
vi.mock('@/hooks/use-is-mobile', async (original) => ({ ...(await original<object>()), useIsMobile: () => media.phone }))

const opened = vi.fn()
const kept = vi.fn()
const written: Record<string, unknown> = {}
let nextId = 0
let id = ''
let route = pageRoute()

const open = (page: PageView): void => {
  opened(page.id)
  useFilePreviewStore.getState().reveal(toFileItem({ id: page.id, filename: page.filename, fileSize: null, contentType: 'text/markdown', status: null, folderId: null, createdAt: '2026-12-23T09:00:00.000Z', authoredBy: 'user' }), {})
}

function Files({ sheetElsewhere = false }: { sheetElsewhere?: boolean }) {
  const page = useNewPage({ shelf: { scope: 'personal' }, folderId: null, onCreated: open, onKept: kept })
  return (
    <main id="main-content">
      <button onClick={() => void page.create()}>New</button>
      <button onClick={() => void page.create({ title: 'Dach' })}>New with a title</button>
      {!sheetElsewhere && <NewPageSheet />}
    </main>
  )
}

const ask = async (): Promise<void> => {
  render(<Files />)
  await userEvent.click(screen.getByRole('button', { name: 'New' }))
}
const answered = async (): Promise<void> => {
  route.release()
  await waitFor(() => expect(opened).toHaveBeenCalledWith(id))
}

beforeEach(() => {
  vi.clearAllMocks()
  media.phone = false
  address.query = ''
  window.sessionStorage.clear()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, handoff: false })
  for (const key of Object.keys(written)) delete written[key]
  id = `sheet-page-${++nextId}`
  route = pageRoute({ held: true, id })
  server.use(
    route.handler,
    http.patch('/api/documents/:id', async ({ request, params }) => {
      written.title = ((await request.json()) as { displayName: string }).displayName
      return HttpResponse.json({ id: params.id, filename: 'Untitled page.md', displayName: written.title })
    }),
    http.put('/api/documents/:id/page', async ({ request }) => {
      written.text = await request.json()
      return HttpResponse.json({ saved: { id, contentHash: 'h2', standing: 'typing', draftVersionId: null, held: [], editedAt: null, editedBy: null } })
    }),
    http.get('/api/documents/:id/page', () => HttpResponse.json({ page: createdPage({ id }) })),
    http.post('/api/documents/:id/bin', ({ params }) => {
      if (params.id === id) written.binned = params.id
      return HttpResponse.json({ documentId: params.id, binEntryId: 'b-1', purgeAfter: '2027-01-23T09:00:00.000Z' })
    }),
  )
})
afterEach(() => void newPageGivenUp())

describe('the sheet of a page that is being made', () => {
  it.each([false, true])('takes the title from the press on, then the text, and hands both to the page (phone: %s)', async (phone) => {
    media.phone = phone
    await ask()
    expect(screen.getByRole('textbox', { name: 'Title of the page' })).toHaveFocus()
    expect(opened).not.toHaveBeenCalled()
    await userEvent.keyboard('Protokoll{Enter}Anwesend: alle')
    expect(screen.getByTestId('new-page-sheet-title')).toHaveValue('Protokoll')
    expect(screen.getByTestId('new-page-sheet-text')).toHaveFocus()

    await answered()
    expect(screen.getByTestId('new-page-sheet')).toBeInTheDocument()
    let typed: ReturnType<typeof takeTypedAhead> | undefined
    act(() => void (typed = takeTypedAhead()))
    expect(typed).toEqual({ title: 'Protokoll', text: 'Anwesend: alle' })
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
    expect(written).toEqual({})
  })

  it.each([
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['the way back', () => userEvent.click(screen.getByRole('button', { name: /my files/i }))],
    ['the browser’s Back', async () => act(() => void back.press?.())],
  ])('is left by %s before the page is there, which then never opens and goes to the bin', async (_, leave) => {
    await ask()
    await leave()
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
    route.release()
    await waitFor(() => expect(written.binned).toBe(id))
    expect(opened).not.toHaveBeenCalled()
  })

  it('is called in its path what its title says', async () => {
    await ask()
    expect(screen.getByTestId('new-page-sheet-name')).toHaveTextContent('Untitled page')
    await userEvent.keyboard('Protokoll')
    expect(screen.getByTestId('new-page-sheet-name')).toHaveTextContent('Protokoll')
  })

  it('keeps what was written when Back is pressed after the page is made and before the address names it', async () => {
    await ask()
    await answered()
    await userEvent.keyboard('Protokoll{Enter}Anwesend: alle')
    act(() => void back.press?.())
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
    expect(useFilePreviewStore.getState().file).toBeNull()
    await waitFor(() => expect(written).toMatchObject({ title: 'Protokoll.md', text: { markdown: 'Anwesend: alle\n' } }))
    expect(written.binned).toBeUndefined()
  })

  it('leaves Back to the page itself once the address names it', async () => {
    await ask()
    await answered()
    expect(back.press).not.toBeNull()
    address.query = `doc=${id}`
    await userEvent.keyboard('P')
    expect(back.press).toBeNull()
    expect(screen.getByTestId('new-page-sheet')).toBeInTheDocument()
  })

  it('goes with the listing it was asked from, and what was written is kept', async () => {
    const { rerender } = render(
      <>
        <Files sheetElsewhere />
        <NewPageSheet />
      </>
    )
    await userEvent.click(screen.getByRole('button', { name: 'New' }))
    await userEvent.keyboard('Protokoll')
    rerender(
      <>
        {null}
        <NewPageSheet />
      </>
    )
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
    route.release()
    await waitFor(() => expect(written.title).toBe('Protokoll.md'))
  })

  it('keeps what was written when it is left before the page is there', async () => {
    await ask()
    await userEvent.keyboard('Protokoll{Enter}Anwesend: alle{Enter}Thema: Dach{Escape}')
    route.release()
    await waitFor(() => expect(kept).toHaveBeenCalledWith(expect.objectContaining({ id, title: 'Protokoll' })))
    expect(written).toMatchObject({ title: 'Protokoll.md', text: { markdown: 'Anwesend: alle\n\nThema: Dach\n', ifMatch: 'h1' } })
    expect(written.binned).toBeUndefined()
    expect(opened).not.toHaveBeenCalled()
  })

  it('keeps what was written when the page is closed before its own fields stood there', async () => {
    await ask()
    await userEvent.keyboard('Protokoll')
    await answered()
    await userEvent.keyboard('{Escape}')
    expect(useFilePreviewStore.getState().file).toBeNull()
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
    await waitFor(() => expect(written.title).toBe('Protokoll.md'))
    expect(written.binned).toBeUndefined()
  })

  it('goes when the page cannot be made', async () => {
    server.use(http.post('/api/pages', () => HttpResponse.json({ error: 'no', code: 'INTERNAL' }, { status: 500 })))
    await ask()
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
  })

  it('does not cover a page beside the chat, nor one that is made with its title', async () => {
    render(<Files />)
    await userEvent.click(screen.getByRole('button', { name: 'New with a title' }))
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
    await answered()
    useFilePreviewStore.setState({ mode: 'peek' })
    await userEvent.click(screen.getByRole('button', { name: 'New' }))
    expect(screen.queryByTestId('new-page-sheet')).not.toBeInTheDocument()
  })
})

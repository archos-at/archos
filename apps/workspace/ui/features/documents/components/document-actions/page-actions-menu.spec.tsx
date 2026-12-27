import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import { pageHit, pageId, searchRoute } from '../../pages/page-choices.fixtures'
import { pageOpened } from '../../pages/lib/open-pages'
import type { PageMenuHost } from './document-actions-menu'
import { DocumentActionsTrigger, DocumentObjectMenu } from './document-object-menu'

vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: { id: 'reader-1' }, organizationId: 'org-1' }) }))

const PAGE = pageId(1)
const BOOK = { id: pageId(2), title: 'Handbuch' }
const FILE = { id: PAGE, filename: 'Bemusterung.md', displayName: null, contentType: 'text/markdown', authoredBy: 'user' as const, status: 'completed', folderId: null }

const view = (over: Record<string, unknown> = {}) => ({
  id: PAGE,
  title: 'Bemusterung',
  icon: null,
  filename: 'Bemusterung.md',
  scope: 'project',
  projectId: 'proj-1',
  folderId: null,
  markdown: '',
  contentHash: 'hash',
  standing: 'settled',
  draftVersionId: null,
  agentEdit: null,
  mayEdit: true,
  held: [],
  editedAt: '2026-12-20T08:00:00.000Z',
  editedBy: 'Anna Berger',
  parent: null,
  siblings: [],
  children: [],
  links: [],
  linksCut: false,
  linkedFrom: [],
  ...over,
})

const lastToast = (spy: ReturnType<typeof vi.spyOn>): { said: unknown; undo: (() => void) | undefined } => {
  const [said, options] = spy.mock.lastCall as [unknown, { action?: { onClick: () => void } } | undefined]
  return { said, undo: options?.action?.onClick }
}

function show({ parent = null }: { parent?: typeof BOOK | null } = {}) {
  const host = { shelf: { scope: 'project', projectId: 'proj-1' }, openMade: vi.fn(), onArranged: vi.fn() } satisfies PageMenuHost
  const onDeleted = vi.fn()
  const onMoved = vi.fn()
  render(
    <DocumentObjectMenu
      document={{ ...FILE, pageFacts: { parent, icon: null, editedAt: '2026-12-20T08:00:00.000Z', editedBy: null } }}
      scope="files"
      pages={host}
      onDeleted={onDeleted}
      onMoved={onMoved}
    >
      <DocumentActionsTrigger />
    </DocumentObjectMenu>
  )
  return { host, onDeleted, onMoved }
}

const choose = async (name: RegExp | string) => {
  const user = userEvent.setup()
  await user.click(await screen.findByTestId('document-actions-trigger'))
  await user.click(await screen.findByRole('menuitem', { name }))
  return user
}

let success: ReturnType<typeof vi.spyOn>
let failure: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  window.localStorage.clear()
  success = vi.spyOn(toast, 'success').mockImplementation(() => 'id')
  failure = vi.spyOn(toast, 'error').mockImplementation(() => 'id')
})
afterEach(() => vi.restoreAllMocks())

describe('deleting a page', () => {
  const bin = (binned: () => void) =>
    http.post('/api/documents/:id/bin', () => {
      binned()
      return HttpResponse.json({ documentId: PAGE, binEntryId: 'holder-1', purgeAfter: '2027-01-06T10:00:00.000Z' })
    })

  it('happens at once, after the last words are saved, and is named without its file ending', async () => {
    const order: string[] = []
    const closed = pageOpened(PAGE, { flush: async () => void order.push('saved'), refresh: async () => undefined })
    server.use(bin(() => order.push('binned')))
    const { onDeleted } = show()

    await choose(/^delete/i)

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(PAGE))
    expect(order).toEqual(['saved', 'binned'])
    expect(screen.queryByTestId('document-delete-confirm')).not.toBeInTheDocument()
    const { said, undo } = lastToast(success)
    expect(said).toContain('Bemusterung')
    expect(said).not.toContain('.md')
    expect(undo).toBeDefined()
    closed()
  })

  it.each([
    [3, [], '“Bemusterung” is in the bin with 3 subpages.', undefined],
    [1, [{ id: pageId(8), title: 'Honorar' }], '“Bemusterung” is in the bin with one subpage.', 'You may not delete “Honorar”. The page stays and now lies one level up.'],
    [0, [{ id: pageId(8), title: 'Honorar' }, { id: pageId(9), title: 'Vertrag' }], '“Bemusterung” is in the bin.', 'You may not delete 2 subpages. They stay and now lie one level up.'],
  ])('says that %i pages inside went along and which stayed', async (subpages, stayed, words, below) => {
    server.use(http.post('/api/documents/:id/bin', () => HttpResponse.json({ documentId: PAGE, binEntryId: 'holder-1', purgeAfter: '2027-01-06T10:00:00.000Z', subpages, stayed })))
    show()
    await choose(/^delete/i)
    await waitFor(() => expect(success).toHaveBeenCalled())
    const [said, options] = success.mock.lastCall as [string, { description?: string }]
    expect(said).toContain(words)
    expect(options.description).toBe(below)
  })

  it('leaves the page where it is when it fails, and says so without a file’s words', async () => {
    server.use(http.post('/api/documents/:id/bin', () => new HttpResponse(null, { status: 500 })))
    const { onDeleted } = show()
    await choose(/^delete/i)
    await waitFor(() => expect(failure).toHaveBeenCalledWith('“Bemusterung” could not be deleted. Try again.'))
    expect(onDeleted).not.toHaveBeenCalled()
  })
})

describe('downloading a page', () => {
  it('gives the PDF its reader sees, under its title, with the last words in it', async () => {
    const order: string[] = []
    const closed = pageOpened(PAGE, { flush: async () => void order.push('saved') })
    server.use(
      http.get('/api/documents/:id/page/rendition', () => {
        order.push('printed')
        return new HttpResponse('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } })
      })
    )
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:page')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const names: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download)
    })
    show()
    await choose('Download')
    await waitFor(() => expect(names).toEqual(['Bemusterung.pdf']))
    expect(order).toEqual(['saved', 'printed'])
    closed()
  })
})

describe('duplicating a page', () => {
  it('opens the copy', async () => {
    const copy = view({ id: pageId(3), title: 'Bemusterung (copy)', filename: 'Bemusterung (copy).md' })
    server.use(http.post(`/api/documents/${PAGE}/page/duplicate`, () => HttpResponse.json({ page: copy }, { status: 201 })))
    const { host } = show()
    await choose('Duplicate')
    await waitFor(() => expect(host.openMade).toHaveBeenCalledWith(expect.objectContaining({ id: pageId(3), title: 'Bemusterung (copy)' })))
  })

  it.each([
    [500, 'INTERNAL', '“Bemusterung” could not be duplicated. Try again.'],
    [422, 'UPLOAD_SCREENED', 'The office keeps files named “Bemusterung” back, copies included.'],
  ])('says why it did not when the server answers %i', async (status, code, words) => {
    server.use(http.post(`/api/documents/${PAGE}/page/duplicate`, () => HttpResponse.json({ error: 'no', code }, { status })))
    const { host } = show()
    await choose('Duplicate')
    await waitFor(() => expect(failure).toHaveBeenCalledWith(words, expect.anything()))
    expect(host.openMade).not.toHaveBeenCalled()
  })
})

describe('the page a page lies in', () => {
  const arranging = () => {
    const asked: (string | null)[] = []
    server.use(
      http.patch(`/api/documents/${PAGE}/page/arrangement`, async ({ request }) => {
        const { parentId } = (await request.json()) as { parentId: string | null }
        asked.push(parentId)
        return HttpResponse.json({ page: view({ parent: parentId ? { ...BOOK, href: `/app/projects/proj-1/files?doc=${BOOK.id}`, icon: null } : null }) })
      })
    )
    return asked
  }

  it('is picked among the other pages of the shelf, and undone from the message', async () => {
    const { handler, asked: searches } = searchRoute(({ scope }) => (scope === 'project' ? [pageHit(1, 'Bemusterung'), pageHit(2, 'Handbuch')] : [pageHit(4, 'Fremd')]))
    server.use(handler)
    const asked = arranging()
    const { host } = show()

    const user = await choose('Move into a page')
    const [only, ...others] = await screen.findAllByTestId('page-picker-page')
    expect(only).toHaveTextContent('Handbuch')
    expect(others).toEqual([])
    expect(new Set(searches.map(({ scope }) => scope))).toEqual(new Set(['project']))
    await user.click(only)

    await waitFor(() => expect(host.onArranged).toHaveBeenCalledWith(PAGE, expect.objectContaining({ parent: BOOK })))
    expect(lastToast(success).said).toBe('“Bemusterung” is now in “Handbuch”')
    await act(async () => lastToast(success).undo?.())
    await waitFor(() => expect(asked).toEqual([BOOK.id, null]))
  })

  it('is left from the menu, which names it', async () => {
    const asked = arranging()
    const { host } = show({ parent: BOOK })
    await choose('Take out of “Handbuch”')
    await waitFor(() => expect(host.onArranged).toHaveBeenCalledWith(PAGE, expect.objectContaining({ parent: null })))
    expect(asked).toEqual([null])
    expect(lastToast(success).said).toBe('“Bemusterung” is no longer in “Handbuch”')
  })

  it('cannot be a page that lies in it', async () => {
    const { handler } = searchRoute(() => [pageHit(2, 'Handbuch')])
    server.use(handler, http.patch(`/api/documents/${PAGE}/page/arrangement`, () => HttpResponse.json({ error: 'no', code: 'CONFLICT', details: { reason: 'inside-itself' } }, { status: 409 })))
    const { host } = show()
    const user = await choose('Move into a page')
    await user.click(await screen.findByTestId('page-picker-page'))
    await waitFor(() => expect(failure).toHaveBeenCalledWith('“Bemusterung” cannot lie in itself, nor in a page that lies in it.'))
    expect(host.onArranged).not.toHaveBeenCalled()
  })
})

describe('moving a page to a folder where nobody handed the folders over', () => {
  it('reads them once asked', async () => {
    const read = vi.fn()
    server.use(
      http.get('/api/projects/proj-1/folders', () => {
        read()
        return HttpResponse.json({ folders: [{ id: 'f-1', name: 'Protokolle', path: 'Protokolle', parentId: null }] })
      })
    )
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('document-actions-trigger'))
    expect(read).not.toHaveBeenCalled()
    await user.click(await screen.findByRole('menuitem', { name: /move to/i }))
    expect(await screen.findByText('Protokolle')).toBeInTheDocument()
  })
})

describe('renaming a page', () => {
  it('speaks of a page and its title, and shows no file ending', async () => {
    show()
    await choose(/rename/i)
    expect(await screen.findByRole('dialog')).toHaveTextContent('Rename page')
    expect(screen.getByLabelText('Title')).toHaveValue('Bemusterung')
    expect(screen.queryByTestId('rename-extension')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog')).not.toHaveTextContent('.md')
  })
})

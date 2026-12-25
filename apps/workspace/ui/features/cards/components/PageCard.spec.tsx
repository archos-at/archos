import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { AnswerCard } from '@/shared/cards/schemas'
import { AnswerCards } from './AnswerCards'

const push = vi.hoisted(() => vi.fn())
const at = vi.hoisted(() => ({ pathname: '/app/projects/p1/chat' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => at.pathname,
  useSearchParams: () => new URLSearchParams(),
}))

const peek = vi.hoisted(() => vi.fn(async (_target: unknown) => true))
vi.mock('@/features/documents/lib/open-filed-document', () => ({ openDocumentPeek: peek, openFiledDocument: vi.fn() }))
vi.mock('@/hooks/use-seen-once', () => ({ useSeenOnce: () => [() => {}, true] }))

const idOf = (n: number): string => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const PAGE = idOf(1)

interface Stored {
  title?: string
  icon?: string | null
  projectId?: string | null
  collectionName?: string
  folderId?: string | null
  parent?: string
}

const stored = new Map<string, Stored | number>()
const asked: string[] = []

const rowOf = (id: string, { title = 'Bauherrengespräch', icon = null, projectId = null, collectionName = 'office', folderId = null, parent }: Stored) => ({
  id,
  filename: `${title}.md`,
  fileSize: 1,
  contentType: 'text/markdown',
  status: 'stored',
  createdAt: '2026-10-14T08:00:00.000Z',
  projectId,
  collectionName,
  folderId,
  pageFacts: { icon, parent: parent ? { id: idOf(99), title: parent } : null, editedAt: '2026-10-14T08:00:00.000Z', editedBy: null },
})

function answer(url: string): Response {
  asked.push(url)
  const [, id = '', part] = /^\/api\/documents\/([^/]+)(\/thumbnail)?$/.exec(url) ?? []
  if (url === '/api/projects/p1') return Response.json({ id: 'p1', name: 'Wohnbau Nord' })
  if (url.endsWith('/folders')) return Response.json({ folders: [{ id: 'f-1', name: 'Protokolle' }] })
  const page = stored.get(id)
  if (page === undefined || typeof page === 'number') return Response.json({}, { status: page ?? 404 })
  return Response.json(part ? { opening: [{ kind: 'text', runs: [{ text: `Anfang von ${page.title ?? 'Bauherrengespräch'}` }] }] } : { document: rowOf(id, page) })
}

const card = (fields: Partial<Extract<AnswerCard, { type: 'page' }>> = {}): AnswerCard => ({ type: 'page', document_id: PAGE, change: 'made', title: 'Entwurf', icon: '📌', ...fields })

const show = (...cards: AnswerCard[]) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <AnswerCards cards={cards} />
    </I18nProvider>
  )

beforeEach(() => {
  stored.clear()
  asked.length = 0
  push.mockClear()
  peek.mockClear()
  peek.mockResolvedValue(true)
  at.pathname = '/app/projects/p1/chat'
  vi.stubGlobal('fetch', async (input: string) => answer(input))
})
afterEach(() => vi.unstubAllGlobals())

describe('the card of a page', () => {
  it('shows the page as it is now: its name, its sign, its place and how it starts', async () => {
    stored.set(PAGE, { title: 'Bauherrengespräch', icon: '🏗️', projectId: 'p1', folderId: 'f-1' })
    show(card())
    const shown = await screen.findByRole('group', { name: 'Neue Seite: Bauherrengespräch' })
    expect(within(shown).getAllByText('🏗️').length).toBeGreaterThan(0)
    expect(within(shown).queryByText('📌')).toBeNull()
    await waitFor(() => expect(within(shown).getByTestId('page-card-place')).toHaveTextContent('Wohnbau NordProtokolle'))
    expect(await within(shown).findByText('Anfang von Bauherrengespräch')).toBeInTheDocument()
  })

  it.each([
    ['a page of a page', { projectId: 'p1', folderId: 'f-1', parent: 'Bauteilkatalog' }, 'Wohnbau NordBauteilkatalog', `/app/projects/p1/files?doc=${PAGE}`],
    ['the person’s own shelf', { collectionName: 'personal_o__u' }, 'Meine Ablage', `/app/personal-shelf?doc=${PAGE}`],
    ['the office library', { collectionName: 'office', folderId: 'f-1' }, 'BürobibliothekProtokolle', `/app/office-shelf?doc=${PAGE}`],
  ])('says where %s lies and leads there', async (_name, page, place, href) => {
    stored.set(PAGE, page)
    show(card({ change: 'changed' }))
    expect(await screen.findByRole('link', { name: 'Seite öffnen Bauherrengespräch' })).toHaveAttribute('href', href)
    await waitFor(() => expect(screen.getByTestId('page-card-place')).toHaveTextContent(place))
    expect(screen.getByText('Seite geändert')).toBeInTheDocument()
  })

  it.each([404, 403])('leads nowhere when the reader has no such page (%i)', async (status) => {
    stored.set(PAGE, status)
    show(card())
    expect(await screen.findByText('Diese Seite gibt es nicht mehr, oder Sie haben keinen Zugriff darauf.')).toBeInTheDocument()
    expect(screen.getByText('Entwurf')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
    expect(asked.filter((url) => url.endsWith('/thumbnail'))).toEqual([])
  })

  it('can be read again after the reading failed', async () => {
    stored.set(PAGE, 503)
    show(card())
    const again = await screen.findByRole('button', { name: 'Erneut versuchen' })
    expect(screen.queryByRole('link')).toBeNull()
    stored.set(PAGE, {})
    await userEvent.click(again)
    expect(await screen.findByRole('link')).toBeInTheDocument()
  })

  it('follows the page when it is renamed, moved or deleted meanwhile', async () => {
    stored.set(PAGE, { title: 'Vorher', projectId: 'p1' })
    show(card())
    await screen.findByRole('group', { name: 'Neue Seite: Vorher' })
    stored.set(PAGE, { title: 'Nachher', collectionName: 'personal_o__u' })
    notifyDocumentsChanged()
    await screen.findByRole('group', { name: 'Neue Seite: Nachher' })
    await waitFor(() => expect(screen.getByTestId('page-card-place')).toHaveTextContent('Meine Ablage'))
    stored.set(PAGE, 404)
    notifyDocumentsChanged()
    await waitFor(() => expect(screen.queryByRole('link')).toBeNull())
  })
})

describe('a page two answers worked on', () => {
  it('is the same on the card of the earlier answer as on the later one', async () => {
    stored.set(PAGE, { title: 'Vorher' })
    show(card())
    await screen.findByRole('group', { name: 'Neue Seite: Vorher' })
    stored.set(PAGE, { title: 'Nachher' })
    show(card({ change: 'changed' }))
    expect(await screen.findByRole('group', { name: 'Seite geändert: Nachher' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Neue Seite: Nachher' })).toBeInTheDocument()
  })
})

describe('opening it', () => {
  const open = async (): Promise<HTMLElement> => {
    show(card())
    return screen.findByRole('link')
  }

  it.each([
    ['beside the project chat', '/app/projects/p1/chat', { projectId: 'p1' }, { documentId: PAGE, source: 'project', projectId: 'p1' }],
    ['beside the personal chat', '/app/personal/chat', { collectionName: 'personal_o__u' }, { documentId: PAGE, source: 'personal' }],
    ['from the office library', '/app/personal/chat', {}, { documentId: PAGE, source: 'office' }],
  ])('puts it %s', async (_name, pathname, page, target) => {
    at.pathname = pathname
    stored.set(PAGE, page)
    await userEvent.click(await open())
    expect(peek).toHaveBeenCalledWith(target)
    expect(push).not.toHaveBeenCalled()
  })

  it('lies over the chat on a phone', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    stored.set(PAGE, {})
    await userEvent.click(await open())
    expect(peek).toHaveBeenCalledWith({ documentId: PAGE, source: 'office', presentation: 'modal' })
  })

  it('leaves a click with a held key to the browser, which opens a tab', async () => {
    stored.set(PAGE, {})
    const link = await open()
    const taken = vi.fn((event: Event) => event.preventDefault())
    document.addEventListener('click', taken)
    const user = userEvent.setup()
    await user.keyboard('{Control>}')
    await user.click(link)
    document.removeEventListener('click', taken)
    expect(taken).toHaveBeenCalledOnce()
    expect(peek).not.toHaveBeenCalled()
  })

  it('goes to the page’s own address when it cannot be shown here', async () => {
    peek.mockResolvedValue(false)
    stored.set(PAGE, {})
    await userEvent.click(await open())
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/app/office-shelf?doc=${PAGE}`))
  })
})

describe('several pages in one answer', () => {
  const pages = (count: number): AnswerCard[] =>
    Array.from({ length: count }, (_, at) => {
      stored.set(idOf(at + 1), { title: `Seite ${at + 1}` })
      return card({ document_id: idOf(at + 1) })
    })

  it('are cards up to two and one list from three on', async () => {
    const two = show(...pages(2))
    expect(await screen.findAllByTestId('page-card')).toHaveLength(2)
    two.unmount()
    show(...pages(3))
    expect(screen.queryByTestId('page-card')).toBeNull()
    const list = screen.getByRole('group', { name: '3 Seiten' })
    await userEvent.click(await within(list).findByRole('link', { name: 'Seite 2' }))
    expect(peek).toHaveBeenCalledWith({ documentId: idOf(2), source: 'office' })
  })

  it('fold when they are many, and a page that is gone keeps its quiet line', async () => {
    const many = pages(8)
    stored.set(idOf(2), 404)
    show(...many)
    await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(4))
    expect(screen.getAllByTestId('page-card-row')).toHaveLength(5)
    await userEvent.click(screen.getByRole('button', { name: 'Alle 8 Seiten zeigen' }))
    expect(screen.getAllByTestId('page-card-row')).toHaveLength(8)
  })

  it('stand beside the other cards of the answer', async () => {
    show(...pages(3), { type: 'task_created', task_id: idOf(80), kind: 'document', title: 'Aufgabe', goal: 'Ziel' } as AnswerCard)
    expect(await screen.findByTestId('page-card-list')).toBeInTheDocument()
    expect(screen.getByTestId('task-created-card')).toBeInTheDocument()
  })
})

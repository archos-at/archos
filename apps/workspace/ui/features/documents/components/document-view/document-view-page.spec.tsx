import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { askFrameOn, dropAskFrame } from '@/features/chat/ask-frame'
import type { AnnotationView } from '@/lib/annotations/types'
import { placeOnPassage } from '@/lib/annotations/passage-wire'
import type { PageView } from '@/lib/pages/page-wire'
import { useHeldAnswerDraft } from '../../answer-draft'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { json, mark } from './document-view-marks.fixtures'

const nav = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>(), search: '' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(nav.search),
}))

const ID = '00000000-0000-4000-8000-000000000010'
const NOTES = { ...mockFile, id: ID, filename: 'Baubeschreibung.md', displayName: null, contentType: 'text/markdown', authoredBy: 'user' as const }
const HEIGHT = 'Die Raumhöhe beträgt 2,50 m im Erdgeschoss.'
const TEXT = `${HEIGHT}\n\n:::details[Dach]\nIm Dachgeschoss gilt 2,20 m.\n:::\n`

const page: PageView = {
  id: ID,
  title: 'Baubeschreibung',
  icon: null,
  filename: 'Baubeschreibung.md',
  scope: 'project',
  projectId: 'proj-1',
  folderId: null,
  markdown: TEXT,
  contentHash: 'hash-1',
  standing: 'settled',
  draftVersionId: null,
  agentEdit: null,
  mayEdit: true,
  held: [],
  editedAt: null,
  editedBy: null,
  parent: null,
  siblings: [],
  children: [],
  links: [],
  linksCut: false,
  linkedFrom: [],
}

const onWords = (exact: string, overrides: Partial<AnnotationView> = {}) => mark({ documentId: ID, anchor: 'passage', passage: { exact, prefix: '', suffix: '' }, ...overrides })

function serve({ marks = [], isPage = true, over = {} }: { marks?: AnnotationView[]; isPage?: boolean; over?: Partial<PageView> } = {}) {
  const posted: { body: string; passage: { exact: string; prefix: string; suffix: string } }[] = []
  const asked: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    asked.push(url)
    if (url.endsWith('/page')) return isPage ? json({ page: { ...page, ...over } }) : json({ error: 'This document is not a page' }, 404)
    if (url.endsWith('/text')) return json({ text: HEIGHT })
    if (url.endsWith('/thread')) return json({ conversationId: 'conv-md' })
    if (url.endsWith('/annotations') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      posted.push(body)
      return json({ annotation: onWords(body.passage.exact, { id: 'ann-new', number: 9, body: body.body }) })
    }
    if (url.endsWith('/annotations')) return json({ annotations: marks, canAnnotate: true })
    return json({}, 404)
  })
  return { posted, asked }
}

const open = () => render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)
const body = () => screen.findByTestId('page-body')

const selectWords = async (words: string): Promise<void> => {
  const text = await screen.findByText(HEIGHT)
  await act(async () => {
    text.closest<HTMLElement>('.ProseMirror')?.focus()
    const node = text.firstChild!
    const start = (node.textContent ?? '').indexOf(words)
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, start + words.length)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
}

beforeAll(() => {
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(100, 200, 300, 20)
})

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  dropAskFrame()
  nav.search = ''
  nav.push.mockClear()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, viewerTarget: null })
  vi.restoreAllMocks()
})

describe('a page in the document view', () => {
  it('opens to write in, without reading the text of the file a second way', async () => {
    const { asked } = serve()
    open()
    expect(within(await body()).getByText(HEIGHT)).toBeInTheDocument()
    expect(asked.filter((url) => url.endsWith('/text'))).toEqual([])
  })

  it.each([
    [false, 'Not available to you'],
    [true, null],
  ])('says a linked page is closed only where it holds every link (links cut: %s)', async (linksCut, said) => {
    serve({ over: { markdown: '::page[Brandschutz]{href="/app/projects/proj-1/files?doc=00000000-0000-4000-8000-000000000011"}\n', linksCut } })
    open()
    const card = await screen.findByTestId('page-card')
    expect(card).toHaveTextContent('Brandschutz')
    if (said) expect(card).toHaveTextContent(said)
    else expect(card).not.toHaveTextContent('Not available to you')
  })

  it('names the page it lies in before its own name, and leads there', async () => {
    serve()
    const parent = { id: '00000000-0000-4000-8000-000000000020', title: 'Handbuch' }
    render(<DocumentView placement="page" file={{ ...NOTES, pageFacts: { parent, icon: null, editedAt: '2026-12-20T08:00:00.000Z', editedBy: null } }} projectId="proj-1" />)
    const link = screen.getByRole('link', { name: 'Handbuch' })
    const href = `/app/projects/proj-1/files?doc=${parent.id}`
    expect(link).toHaveAttribute('href', href)
    expect(link.compareDocumentPosition(screen.getByTestId('document-view-name')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('document-view-title')).not.toHaveTextContent('.md')
    await userEvent.click(link)
    expect(nav.push).toHaveBeenCalledWith(href)
  })

  it('has everything about it in its own menu', async () => {
    serve()
    render(<DocumentView placement="page" file={{ ...NOTES, pageFacts: { parent: { id: 'p-1', title: 'Handbuch' }, icon: null, editedAt: '2026-12-20T08:00:00.000Z', editedBy: null } }} projectId="proj-1" />)
    await body()
    await userEvent.click(screen.getByTestId('document-actions-trigger'))
    for (const id of ['rename', 'move', 'move-into-page', 'take-out-of-page', 'duplicate', 'delete']) expect(await screen.findByTestId(`document-action-${id}`)).toBeInTheDocument()
  })

  it('is shown as text where the server says it is no page', async () => {
    serve({ isPage: false })
    open()
    expect(await screen.findByTestId('passage-frame')).toHaveTextContent('Die Raumhöhe beträgt')
    expect(screen.queryByTestId('page-document')).toBeNull()
  })

  it('opens the thread of an Anmerkung from its pin, and closes it with Escape', async () => {
    serve({ marks: [onWords('2,50 m', { id: 'ann-7', number: 7, body: 'Gilt das auch im Keller?' })] })
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('passage-mark-7'))
    expect(await screen.findByText('Gilt das auch im Keller?')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText('Gilt das auch im Keller?')).toBeNull())
  })

  it('unfolds what hides the words of the thread that is opened', async () => {
    serve({ marks: [onWords('Dachgeschoss', { id: 'ann-8', number: 8, body: 'Welches?' })] })
    open()
    expect(await screen.findByTestId('page-toggle')).toHaveAttribute('data-open', 'false')
    await userEvent.setup().click(await screen.findByTestId('passage-mark-8'))
    await waitFor(() => expect(screen.getByTestId('page-toggle')).toHaveAttribute('data-open', 'true'))
  })

  it('sets an Anmerkung on the selected words, quoting what stands around them', async () => {
    const { posted } = serve()
    open()
    await selectWords('2,50 m')
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('page-annotate'))
    await user.type(within(await screen.findByTestId('review-draft')).getByTestId('review-draft-body'), 'Nachweis fehlt{Enter}')
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({
      body: 'Nachweis fehlt',
      passage: { exact: '2,50 m', prefix: 'Die Raumhöhe beträgt ', suffix: ' im Erdgeschoss.\nDach\nIm Dachgeschoss gilt 2,20 m.' },
    })
  })

  it('asks about the selected words in the conversation about the page', async () => {
    serve()
    open()
    await selectWords('2,50 m')
    await userEvent.setup().click(await screen.findByTestId('page-ask'))
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-md'))
    expect(askFrameOn(ID)).toMatchObject({ passage: { text: '2,50 m' } })
  })

  it('takes an answer about its words as a draft on those words', async () => {
    serve()
    open()
    await body()
    act(() =>
      useHeldAnswerDraft.setState({
        held: { documentId: ID, body: 'Im Keller gilt 2,20 m.', place: placeOnPassage({ exact: '2,50 m', prefix: '', suffix: '' }), answer: { conversationId: 'conv-1', messageId: 'msg-1', versionId: null }, key: 1 },
      })
    )
    expect(await screen.findByTestId('review-draft')).toHaveTextContent('Im Keller gilt 2,20 m.')
    expect(document.querySelector('.page-passage-open')?.textContent).toBe('2,50 m')
  })

  it('names an Anmerkung whose words are gone, and still opens it', async () => {
    serve({ marks: [onWords('Kellergeschoss', { id: 'ann-9', number: 9, body: 'Fluchtweg?' })] })
    open()
    await userEvent.setup().click(await screen.findByTestId('passage-mark-missing-9'))
    expect(await screen.findByText('Fluchtweg?')).toBeInTheDocument()
  })

  it('opens at the passage a citation read, unfolding what hides it', async () => {
    serve()
    useFilePreviewStore.setState({ viewerTarget: { fileId: ID, page: null, passage: 'Baubeschreibung › Dach\n\nIm **Dachgeschoss** gilt 2,20 m.', regions: null, key: 'cite-1' } })
    open()
    await waitFor(() => {
      expect(document.querySelector('.page-passage-cited')?.textContent).toBe('Im Dachgeschoss gilt 2,20 m')
      expect(screen.getByTestId('page-toggle')).toHaveAttribute('data-open', 'true')
    })
  })

  it('says so where the page no longer holds what a link points at', async () => {
    serve()
    nav.search = `doc=${ID}&highlight=${encodeURIComponent('Die Tiefgarage hat zwölf Stellplätze')}`
    open()
    expect(await screen.findByTestId('page-cited-missing')).toBeInTheDocument()
  })
})

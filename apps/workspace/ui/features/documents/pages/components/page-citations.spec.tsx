import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { I18nProvider } from '@/i18n'
import type { CitedSource } from '@/lib/pages/cited-sources-wire'
import type { PageView } from '@/lib/pages/page-wire'
import { citationKey, citationsIn } from '@/lib/text/page-citations'
import type { PageWriting } from '../hooks/use-page-writing'
import { PageText } from '../lib/page-source'
import { NO_DISCUSSION, PageEditor } from './page-editor'
import { PageSheet } from './page-sheet'

const postSearch = vi.hoisted(() => vi.fn())
vi.mock('@/features/search', () => ({ postSearch, documentHitHref: ({ id }: { id: string }) => `/app/projects/p1/files?doc=${id}` }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Anna Maier' } }) }))
vi.mock('@/features/knowledge/corpus-files', () => {
  const files = [
    { fileName: 'leitfaden-2.pdf', state: 'indexed', displayTitle: 'Leitfaden 2 Brandschutz' },
    { fileName: 'leitfaden-3.pdf', state: 'indexed', displayTitle: 'Leitfaden 3 Hygiene' },
  ]
  return { useCorpusFiles: () => files }
})
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates: vi.fn().mockResolvedValue([]) }))
vi.mock('@/features/knowledge/file-preview', () => ({
  PdfDocumentView: ({ src, page, highlight }: { src: string; page: number; highlight: string }) => <div data-testid="sheets" data-src={src} data-page={page} data-highlight={highlight} />,
  PdfViewerDialog: ({ src, page, onOpenChange }: { src: string; page: number; onOpenChange: (open: boolean) => void }) => (
    <div role="dialog" data-testid="sheets-over-page" data-src={src} data-page={page}>
      <button type="button" onClick={() => onOpenChange(false)}>
        Schließen
      </button>
    </div>
  ),
}))

const DOC = '0f8fad5b-d9cb-469f-a165-70867728950e'
const FIELD = 'Datei oder Richtlinie suchen, Adresse einfügen'
const STATICS = `:cite[Statik, S. 4]{document="${DOC}" page="4" quote="Die Wand trägt."}`
const STATICS_LATER = `:cite[Statik, S. 9]{document="${DOC}" page="9"}`
const GUIDE = ':cite[Leitfaden, Punkt 3.1]{document="leitfaden.pdf" clause="3.1"}'
const NOTE = ':cite[Merkblatt]{url="https://example.at/merkblatt"}'

const EMPTY = { documentId: null, fileName: null, collection: null, shelf: null, projectId: null, href: null, publicUrl: null } as const

function answerTo(markdown: string, standing: CitedSource['standing'] = 'verbatim'): CitedSource[] {
  return citationsIn(markdown).map((citation) => {
    const place = { key: citationKey(citation), page: citation.page, clause: citation.clause, quote: citation.quote, standing }
    if (standing === 'no-document') return { ...EMPTY, ...place, title: citation.label, kind: 'project' }
    if (citation.url) return { ...EMPTY, ...place, title: citation.label, kind: 'web', publicUrl: citation.url }
    if (citation.document === DOC) return { ...EMPTY, ...place, title: 'Statik Neubau', kind: 'project', documentId: DOC, fileName: 'Statik Neubau.pdf', shelf: 'project', projectId: 'p1', href: `/app/projects/p1/files?doc=${DOC}` }
    return { ...EMPTY, ...place, title: 'Leitfaden', kind: 'building_law', fileName: 'leitfaden.pdf', shelf: 'base' }
  })
}

const asked = vi.fn<(path: string) => void>()
const reply = { sources: [] as CitedSource[], refusals: [] as number[] }

async function open(markdown: string, { mayEdit = true, sources = answerTo(markdown), page: facts = {} }: { mayEdit?: boolean; sources?: CitedSource[]; page?: Partial<PageView> } = {}) {
  reply.sources = sources
  let editor: Editor | undefined
  const shown = (contentHash: string) => {
    const page = { id: 'page', scope: 'project', projectId: 'p1', links: [], linkedFrom: [], parent: null, markdown, contentHash, ...facts } as unknown as PageView
    const writing = { mayEdit, view: page, started: (made: Editor) => (editor = made), changed: vi.fn() } as unknown as PageWriting
    return (
      <I18nProvider initialLocale="de">
        <PageSheet>
          <PageEditor page={page} writing={writing} discussion={NO_DISCUSSION} openDocument={vi.fn()} onReady={vi.fn()} onLeaveTop={vi.fn()} titleRest={{ onReturned: vi.fn(), onTakenAgain: vi.fn() }} starter={{ onStarted: vi.fn(), onTakenBack: vi.fn() }} />
        </PageSheet>
      </I18nProvider>
    )
  }
  const view = render(shown('hash-1'))
  await waitFor(() => expect(editor).toBeDefined())
  const made = editor as Editor
  return {
    editor: made,
    saved: async (contentHash: string) => act(async () => view.rerender(shown(contentHash))),
    written: () => new PageText().write(made.state.doc).trimEnd(),
  }
}

const markers = (): HTMLElement[] => screen.queryAllByTestId('page-citation').flatMap((element) => within(element).queryAllByRole('button'))
const numbers = (): (string | null)[] => markers().map(({ textContent }) => textContent)
const list = () => within(screen.getByTestId('page-sources'))
const onTouch = (): void => void vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))

beforeEach(() => {
  vi.stubGlobal('__UI_SDK_STRICT__', true)
  postSearch.mockResolvedValue({ sections: {} })
  asked.mockReset()
  reply.refusals = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      asked(String(input))
      if (!String(input).endsWith('/page/sources')) return Response.json({})
      const refusal = reply.refusals.shift()
      return refusal ? Response.json({ error: 'refused' }, { status: refusal }) : Response.json({ contentHash: 'hash', sources: reply.sources })
    })
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the marker of a citation', () => {
  it('is the number of its source, the same one wherever the same place is cited', async () => {
    await open(`Die Wand trägt${STATICS}${GUIDE}. Das Merkblatt sagt es${NOTE}, die Statik auch${STATICS}.`)
    expect(numbers()).toEqual(['1', '2', '3', '1'])
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName('Quelle 1: Statik Neubau — Vorschau öffnen'))
    expect(markers()[0]).not.toHaveClass('bg-muted')
  })

  it('counts again when a sentence with an earlier source is written, and back when that is undone', async () => {
    const { editor } = await open(`Eins${STATICS}\n\nZwei${GUIDE}`)
    act(() => void editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'citation', attrs: { label: 'Merkblatt', url: 'https://example.at/merkblatt' } }] }))
    await waitFor(() => expect(numbers()).toEqual(['1', '2', '3']))
    expect(list().getAllByTestId('page-source')).toHaveLength(3)
    act(() => void editor.commands.undo())
    await waitFor(() => expect(numbers()).toEqual(['1', '2']))
  })

  it('says what the citation itself says until the server has answered', async () => {
    await open(`Die Wand trägt${STATICS}.`, { sources: [] })
    const [marker] = markers()
    expect(marker).toHaveAccessibleName('Quelle 1: Statik, S. 4 — Vorschau öffnen')
    expect(marker).toHaveClass('bg-muted')
    act(() => marker?.focus())
    const peek = await screen.findByRole('dialog')
    expect(peek).toHaveTextContent('Statik, S. 4')
    expect(peek).toHaveTextContent('Die Wand trägt.')
    expect(within(peek).queryByRole('button', { name: 'An dieser Stelle öffnen' })).not.toBeInTheDocument()
  })

  it.each([
    ['absent', 'Diese Worte stehen nicht mehr in der Quelle.'],
    ['no-document', 'Dieses Dokument gibt es nicht mehr, oder Sie haben keinen Zugriff darauf.'],
  ] as const)('says quietly that its source is %s', async (standing, words) => {
    await open(`Die Wand trägt${STATICS}.`, { sources: answerTo(STATICS, standing) })
    await waitFor(() => expect(markers()[0]).toHaveAccessibleDescription(words))
    act(() => markers()[0]?.focus())
    expect(await screen.findByRole('dialog')).toHaveTextContent(words)
  })
})

describe('the preview of a citation', () => {
  it('shows title, place and words, and opens the source at its place over a page without room beside it', async () => {
    await open(`Die Wand trägt${STATICS}.`)
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName(/Statik Neubau/))
    await userEvent.hover(markers()[0]!)
    const peek = await screen.findByRole('dialog')
    expect(peek).toHaveTextContent('Statik Neubau')
    expect(peek).toHaveTextContent('S. 4')
    expect(peek).toHaveTextContent('Die Wand trägt.')
    await userEvent.click(within(peek).getByRole('button', { name: 'An dieser Stelle öffnen' }))
    const viewer = await screen.findByTestId('sheets-over-page')
    expect(viewer).toHaveAttribute('data-src', `/api/documents/${DOC}/file`)
    expect(viewer).toHaveAttribute('data-page', '4')
    await userEvent.click(within(viewer).getByRole('button'))
    expect(screen.queryByTestId('sheets-over-page')).not.toBeInTheDocument()
    expect(markers()[0]).toHaveFocus()
    expect(screen.queryByText('An dieser Stelle öffnen')).not.toBeInTheDocument()
  })

  it('names a paragraph of a law as it is written, and opens a file of the base knowledge by its name', async () => {
    await open('Laut Gesetz:cite[Leitfaden, § 88]{document="leitfaden.pdf" clause="§ 88" page="2"}.')
    await waitFor(() => expect(list().getByTestId('page-source')).toHaveTextContent('§ 88 · S. 2'))
    expect(list().getByTestId('page-source')).not.toHaveTextContent('Punkt')
    act(() => markers()[0]?.focus())
    expect(await screen.findByRole('dialog')).toHaveTextContent('§ 88, S. 2')
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByTestId('sheets-over-page')).toHaveAttribute('data-src', '/api/knowledge-base/documents/leitfaden.pdf')
  })

  it('opens beside a page with room for it, by Enter, and Escape closes it again', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1300)
    await open(`Die Wand trägt${STATICS}.`)
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName(/Statik Neubau/))
    act(() => markers()[0]?.focus())
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Enter}')
    const pane = await screen.findByRole('complementary', { name: 'Quelle: Statik Neubau' })
    expect(within(pane).getByTestId('sheets')).toHaveAttribute('data-highlight', 'Die Wand trägt.')
    expect(pane).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByTestId('cited-source-pane')).not.toBeInTheDocument()
    expect(markers()[0]).toHaveFocus()
  })

  it('comes from the bottom edge on a phone', async () => {
    onTouch()
    await open(`Die Wand trägt${STATICS}.`)
    await userEvent.click(markers()[0]!)
    const sheet = await screen.findByRole('dialog')
    expect(sheet.querySelector('[data-presentation=sheet]')).not.toBeNull()
  })

  describe('under a finger that lands beside it', () => {
    const tapBeside = async (editor: Editor): Promise<boolean> => {
      const [first, second] = markers() as [HTMLElement, HTMLElement]
      vi.spyOn(first, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 20, 20))
      vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(124, 50, 20, 20))
      const text = editor.view.dom.querySelector('p') as HTMLElement
      const at = { clientX: 134, clientY: 80 }
      fireEvent.pointerDown(text, { ...at, pointerType: 'touch' })
      const bringsKeyboard = fireEvent.mouseDown(text, at)
      await act(async () => void fireEvent.click(text, at))
      return bringsKeyboard
    }
    const TWO = `Die Wand trägt${STATICS}:cite[Merkblatt]{url="https://example.org/merkblatt"}.`

    it('opens the nearest one, and no keyboard', async () => {
      onTouch()
      const { editor } = await open(TWO)
      expect(await tapBeside(editor)).toBe(false)
      expect(within(await screen.findByRole('dialog')).getByRole('heading')).toHaveTextContent('Merkblatt')
    })

    it('leaves the tap to the text while somebody is writing', async () => {
      onTouch()
      const { editor } = await open(TWO)
      act(() => editor.view.focus())
      await tapBeside(editor)
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  it('opens an address in a tab of its own', async () => {
    const opened = vi.fn()
    vi.stubGlobal('open', opened)
    await open(`Siehe Merkblatt${NOTE}.`)
    await userEvent.click(list().getByRole('button', { name: 'Quelle ansehen: Merkblatt' }))
    expect(opened).toHaveBeenCalledWith('https://example.at/merkblatt', '_blank', 'noopener,noreferrer')
  })
})

describe('the request for the sources', () => {
  const requests = (): number => asked.mock.calls.filter(([path]) => path === '/api/documents/page/page/sources').length

  it('is one for the page, and another only when a save brought a new citation', async () => {
    const { editor, saved } = await open(`Eins${STATICS} zwei${GUIDE} drei${NOTE}`)
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName(/Statik Neubau/))
    expect(requests()).toBe(1)
    act(() => void editor.commands.insertContentAt(1, 'Noch '))
    await saved('hash-2')
    expect(requests()).toBe(1)
    act(() => void editor.commands.insertContentAt(1, { type: 'citation', attrs: { label: 'Statik, S. 9', document: DOC, page: 9 } }))
    expect(requests()).toBe(1)
    reply.sources = answerTo(STATICS_LATER)
    await saved('hash-3')
    expect(requests()).toBe(2)
    await waitFor(() => expect(numbers()).toEqual(['1', '2', '3', '4']))
  })

  it('is made again after one the server was too busy for', async () => {
    reply.refusals = [503]
    await open(`Die Wand trägt${STATICS}.`)
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName(/Statik Neubau/), { timeout: 3_000 })
    expect(requests()).toBe(2)
  })

  it('is made again once the connection is back', async () => {
    reply.refusals = [404]
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await open(`Die Wand trägt${STATICS}.`)
    await waitFor(() => expect(requests()).toBe(1))
    online.mockReturnValue(true)
    act(() => void window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName(/Statik Neubau/))
  })

  it('is not made for a page that cites nothing', async () => {
    await open('Kein Beleg.')
    expect(requests()).toBe(0)
    expect(screen.queryByTestId('page-sources')).not.toBeInTheDocument()
  })
})

describe('the sources at the foot of a page', () => {
  it('are one row per document, whose numbers lead back to the sentence', async () => {
    await open(`Eins${STATICS} zwei${GUIDE}\n\nDrei${STATICS_LATER}`)
    await waitFor(() => expect(list().getAllByTestId('page-source')).toHaveLength(2))
    const [statics, guide] = list().getAllByTestId('page-source')
    expect(statics).toHaveTextContent(/^13Statik NeubauS\. 4, 9$/)
    expect(guide).toHaveTextContent('Punkt 3.1')
    const scrolled = vi.spyOn(markers()[2]!, 'scrollIntoView').mockImplementation(() => undefined)
    fireEvent.click(within(statics!).getByRole('button', { name: 'Zur Stelle im Text, Quelle 3' }), { detail: 1 })
    expect(scrolled).toHaveBeenCalledOnce()
    expect(markers()[2]).not.toHaveFocus()
  })
})

describe('adding a source', () => {
  const HIT = { kind: 'document', id: DOC, name: 'Statik Neubau.pdf', filename: 'Statik Neubau.pdf', title: null, shelf: 'project', projectId: 'p1', projectName: 'Schule' }
  const startAdding = async (editor: Editor): Promise<void> => {
    act(() => {
      editor.view.focus()
      editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    })
    for (const letter of ' /quelle') await act(async () => editor.view.dispatch(editor.state.tr.insertText(letter)))
    await act(async () => void fireEvent.keyDown(editor.view.dom, { key: 'Enter' }))
  }

  it.each([
    ['above its fields on a phone, where the keyboard takes what is below them', true],
    ['below them elsewhere', false],
  ])('is saved by a button %s', async (_where, isOnPhone) => {
    if (isOnPhone) onTouch()
    postSearch.mockResolvedValue({ sections: { document: { hits: [HIT] } } })
    const { editor } = await open('Die Wand trägt')
    await startAdding(editor)
    await userEvent.type(await screen.findByRole('combobox', { name: FIELD }), 'statik')
    await userEvent.click(await screen.findByRole('option', { name: /Statik Neubau/ }))
    const field = await screen.findByLabelText('Seite')
    const isAbove = (screen.getByRole('button', { name: 'Einfügen' }).compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(isAbove).toBe(isOnPhone)
  })

  it('goes from the menu to the document, its page and its words with the keyboard alone, tight behind the word', async () => {
    postSearch.mockResolvedValue({ sections: { document: { hits: [HIT] } } })
    const { editor, written } = await open('Die Wand trägt')
    const scrolled = vi.spyOn(HTMLElement.prototype, 'focus')
    await startAdding(editor)
    await userEvent.type(await screen.findByRole('combobox', { name: FIELD }), 'statik')
    await screen.findByRole('option', { name: /Statik Neubau/ })
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByLabelText('Seite')).toHaveFocus()
    await userEvent.keyboard('4')
    await userEvent.type(screen.getByLabelText('Wortlaut'), 'Die Wand trägt.{Enter}')
    expect(written()).toBe(`Die Wand trägt:cite[Statik Neubau.pdf, S. 4]{document="${DOC}" page="4" quote="Die Wand trägt."}`)
    expect(screen.queryByTestId('page-citation-form')).not.toBeInTheDocument()
    expect(editor.isFocused).toBe(true)
    expect(scrolled.mock.contexts.every((element, index) => element !== editor.view.dom || scrolled.mock.calls[index]?.[0]?.preventScroll === true)).toBe(true)
  })

  it('finds a guideline of the base knowledge by its name and cites it at its page', async () => {
    const { editor, written } = await open('Die Wand trägt')
    await startAdding(editor)
    await userEvent.type(await screen.findByRole('combobox', { name: FIELD }), 'leit brand')
    await userEvent.click(await screen.findByRole('option', { name: /Leitfaden 2 Brandschutz/ }))
    await userEvent.type(await screen.findByLabelText('Seite'), '7{Enter}')
    expect(written()).toBe('Die Wand trägt:cite[Leitfaden 2 Brandschutz, S. 7]{document="leitfaden-2.pdf" page="7"}')
  })

  it('takes a pasted address and gives it the name the person writes', async () => {
    const { editor, written } = await open('Laut Merkblatt')
    await startAdding(editor)
    await userEvent.type(await screen.findByRole('combobox', { name: FIELD }), 'https://example.at/merkblatt')
    await userEvent.keyboard('{Enter}')
    const name = await screen.findByLabelText('Bezeichnung')
    expect(name).toHaveValue('example.at')
    await userEvent.clear(name)
    await userEvent.type(name, 'Merkblatt 7{Enter}')
    expect(written()).toBe('Laut Merkblatt:cite[Merkblatt 7]{url="https://example.at/merkblatt"}')
  })

  it('takes the pasted link of a page here, and asks for no sheet of it', async () => {
    const { editor, written } = await open('Laut Besprechung')
    vi.mocked(fetch).mockImplementation(async (input) => Response.json(String(input).includes(DOC) ? { document: { id: DOC, filename: 'Besprechung.md', displayName: null } } : { contentHash: 'hash', sources: [] }))
    await startAdding(editor)
    await userEvent.type(await screen.findByRole('combobox', { name: FIELD }), `${window.location.origin}/app/projects/p1/files?doc=${DOC}`)
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByLabelText('Punkt')).toHaveFocus()
    expect(screen.queryByLabelText('Seite')).not.toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    expect(written()).toBe(`Laut Besprechung:cite[Besprechung]{document="${DOC}"}`)
  })

  it('leaves the text as it was on Escape', async () => {
    const { editor, written } = await open('Die Wand trägt')
    await startAdding(editor)
    await screen.findByRole('combobox', { name: FIELD })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('page-citation-form')).not.toBeInTheDocument())
    expect(written()).toBe('Die Wand trägt')
  })

  it('finds what lies on the own shelf only for a page that lies there too', async () => {
    const { editor } = await open('Notiz', { page: { scope: 'personal', projectId: null } })
    await startAdding(editor)
    await userEvent.type(await screen.findByRole('combobox', { name: FIELD }), 'statik')
    await waitFor(() => expect(postSearch.mock.calls.map(([scope]) => (scope as { scope: string }).scope)).toEqual(['office', 'personal']))
  })
})

describe('a citation that stands', () => {
  const peekOf = async (marker: HTMLElement | undefined): Promise<ReturnType<typeof within>> => {
    act(() => marker?.focus())
    return within(await screen.findByRole('dialog'))
  }

  it('gets another place from its preview, and its label with it', async () => {
    const { written } = await open(`Die Wand trägt${STATICS}.`)
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName(/Statik Neubau/))
    await userEvent.click((await peekOf(markers()[0])).getByRole('button', { name: 'Quelle bearbeiten' }))
    const page = await screen.findByLabelText('Seite')
    await userEvent.clear(page)
    await userEvent.type(page, '7{Enter}')
    expect(written()).toBe(`Die Wand trägt:cite[Statik Neubau, S. 7]{document="${DOC}" page="7" quote="Die Wand trägt."}.`)
  })

  it('is changed on a phone in a form that stays once the preview is gone', async () => {
    onTouch()
    const { written } = await open(`Die Wand trägt${STATICS}.`)
    await userEvent.click(markers()[0]!)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Quelle bearbeiten' }))
    const page = await screen.findByLabelText('Seite')
    await waitFor(() => expect(document.querySelector('[data-citation-sheet]')).toBeNull())
    expect(page).toHaveFocus()
    await userEvent.clear(page)
    await userEvent.type(page, '7{Enter}')
    expect(written()).toContain('page="7"')
  })

  it('is taken out from its preview', async () => {
    const { written } = await open(`Die Wand trägt${STATICS}.`)
    await userEvent.click((await peekOf(markers()[0])).getByRole('button', { name: 'Quelle entfernen' }))
    await waitFor(() => expect(written()).toBe('Die Wand trägt.'))
    expect(screen.queryByTestId('page-sources')).not.toBeInTheDocument()
  })

  it('is only read where the page may only be read', async () => {
    await open(`Die Wand trägt${STATICS}.`, { mayEdit: false })
    await waitFor(() => expect(markers()[0]).toHaveAccessibleName(/Statik Neubau/))
    const peek = await peekOf(markers()[0])
    expect(peek.getByRole('button', { name: 'An dieser Stelle öffnen' })).toBeInTheDocument()
    expect(peek.queryByRole('button', { name: 'Quelle bearbeiten' })).not.toBeInTheDocument()
    expect(peek.queryByRole('button', { name: 'Quelle entfernen' })).not.toBeInTheDocument()
  })

  it('lets the keyboard in from the text, and out again', async () => {
    const { editor } = await open(`Die Wand trägt${STATICS}.`)
    act(() => {
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 15)))
      fireEvent.keyDown(editor.view.dom, { key: 'Enter' })
    })
    expect(markers()[0]).toHaveFocus()
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(markers()[0]).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(editor.isFocused).toBe(true)
  })
})

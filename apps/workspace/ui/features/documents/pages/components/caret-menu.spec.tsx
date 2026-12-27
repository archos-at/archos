import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { createAgent } from '@ui-sdk/react/agent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTriggerMenuController } from '@/components/ui/trigger-menu'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import type { BlockHost, InsertAs } from '../lib/page-blocks'
import { PAGE_SCHEMA } from '../lib/page-schema'
import { PageText, pageContent, readPageSource } from '../lib/page-source'
import { CaretMenu } from './caret-menu'

const DOC = '0f8fad5b-d9cb-469f-a165-70867728950e'
const { postSearch, listAssignmentCandidates, useAuth } = vi.hoisted(() => ({ postSearch: vi.fn(), listAssignmentCandidates: vi.fn(), useAuth: vi.fn() }))
vi.mock('@/features/search', () => ({ postSearch, documentHitHref: ({ id }: { id: string }) => `/app/projects/p1/files?doc=${id}` }))
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates }))
vi.mock('@/adapters/auth', () => ({ useAuth }))

const page = { id: 'page', scope: 'project', projectId: 'p1', links: [], linkedFrom: [], parent: null } as unknown as PageView
const agent = createAgent()
let editor: Editor | null = null

function open(markdown: string, insertAs: InsertAs = 'link', at: Partial<PageView> = {}) {
  const element = document.body.appendChild(document.createElement('div'))
  const made = new Editor({ element, extensions: PAGE_SCHEMA, content: pageContent(readPageSource(markdown)) })
  editor = made
  const onCreate = vi.fn()
  const host = { projectId: 'p1', template: () => '', blocksFrom: () => [], addSubpage: vi.fn(), pickImage: vi.fn(), drawSketch: vi.fn(), pickFromList: vi.fn(), cite: vi.fn() } satisfies BlockHost
  render(
    <I18nProvider initialLocale="de">
      <CaretMenu editor={made} controller={createTriggerMenuController()} host={host} page={{ ...page, ...at }} insertAs={insertAs} onCreate={onCreate} onClosed={vi.fn()} />
    </I18nProvider>
  )
  act(() => {
    made.view.focus()
    made.commands.setTextSelection(made.state.doc.content.size - 1)
  })
  const write = async (text: string): Promise<void> => {
    for (const letter of text) await act(async () => made.view.dispatch(made.state.tr.insertText(letter)))
  }
  const press = async (key: string): Promise<void> => act(async () => void fireEvent.keyDown(made.view.dom, { key }))
  const written = (): string => new PageText().write(made.state.doc).trimEnd()
  return { made, host, onCreate, write, press, written }
}
const groups = (): string[] => screen.queryAllByRole('group').map((group) => group.querySelector('[role=option]')?.getAttribute('data-testid') ?? '')
const offered = (): string[] => screen.queryAllByRole('option').map((option) => option.textContent ?? '')

beforeEach(() => {
  vi.stubGlobal('__UI_SDK_STRICT__', true)
  postSearch.mockResolvedValue({ sections: {} })
  listAssignmentCandidates.mockResolvedValue([])
  useAuth.mockReturnValue({ user: { id: 'user_me', name: 'Anna Maier', email: 'anna@example.at' } })
})
afterEach(() => {
  cleanup()
  editor?.view.dom.parentElement?.remove()
  editor?.destroy()
  editor = null
  vi.unstubAllGlobals()
})

describe('the menu a slash opens', () => {
  it('narrows as the person types, and Enter puts the element in place of what was typed', async () => {
    const { write, press, written } = open('')
    await write('/')
    expect(offered().length).toBeGreaterThan(20)
    await write('hinw')
    expect(offered()).toEqual([expect.stringContaining('Hinweis')])
    await press('Enter')
    expect(written()).toBe(':::callout{tone="note"}\n:::')
    await waitFor(() => expect(offered()).toEqual([]))
  })

  it('shows nothing else while it closes', async () => {
    const { write, press } = open('')
    await write('/hinw')
    const seen = new Set<string>()
    const watch = new MutationObserver(() => screen.queryAllByRole('option', { hidden: true }).forEach((option) => seen.add(option.dataset.testid ?? '')))
    watch.observe(document.body, { childList: true, subtree: true })
    await press('Enter')
    await waitFor(() => expect(screen.queryByTestId('page-caret-menu')).not.toBeInTheDocument())
    watch.disconnect()
    expect([...seen].filter((id) => id !== 'page-menu-callout')).toEqual([])
  })

  it('knows the English words in German too', async () => {
    const { write } = open('')
    await write('/head')
    expect(offered().map((text) => text.slice(0, 13))).toEqual(['Überschrift 1', 'Überschrift 2', 'Überschrift 3'])
  })

  it('is walked with the arrows', async () => {
    const { write, press, written } = open('')
    await write('/')
    await press('ArrowDown')
    await press('Enter')
    await write('Dach')
    expect(written()).toBe('# Dach')
  })

  it('leaves the text alone on Escape and in the middle of a word', async () => {
    const { write, press, written } = open('')
    await write('/')
    await press('Escape')
    expect(offered()).toEqual([])
    await write('h und/oder')
    expect(offered()).toEqual([])
    expect(written()).toBe('/h und/oder')
  })

  it('offers in a cell of a table only what fits into a line', async () => {
    const { made, write } = open('| Bauteil |\n| - |\n| Dach |')
    act(() => void made.commands.setTextSelection(4))
    await write(' /')
    expect(offered()).toEqual([expect.stringContaining('Seite verlinken'), expect.stringContaining('Quelle'), expect.stringContaining('Datum')])
  })
})

describe('the menu an at sign opens', () => {
  beforeEach(() => {
    postSearch.mockResolvedValue({
      sections: { document: { hits: [{ kind: 'document', id: DOC, name: 'Brandschutz', filename: 'Brandschutz.md', isPage: true, title: null, projectName: 'Schule' }] }, project: { hits: [{ kind: 'project', id: 'p2', name: 'Brandner Haus' }] } },
    })
    listAssignmentCandidates.mockResolvedValue([{ userId: 'user_1', name: 'Brigitte Brand', profilePictureUrl: null }])
  })

  it('offers people, pages and projects, and links the page that was picked', async () => {
    const { write, written } = open('Siehe')
    await write(' @brand')
    await waitFor(() => expect(offered().map((text) => text.replace(/^BB/, ''))).toEqual(['Brigitte Brand', 'BrandschutzSchule', expect.stringContaining('brand'), 'Brandner Haus']))
    await act(async () => void fireEvent.click(screen.getByTestId(`page-menu-document-${DOC}`)))
    expect(written()).toBe(`Siehe [Brandschutz](/app/projects/p1/files?doc=${DOC})`)
  })

  it('finds the pages of one’s own shelf from a page there, and asks for no private ones on a shared shelf', async () => {
    const own = { kind: 'document', id: DOC, name: 'Bauherrengespräch', filename: 'Bauherrengespräch.md', isPage: true, title: null, projectName: null, shelf: 'personal' }
    postSearch.mockImplementation(async ({ scope }: { scope: string }) => ({ sections: scope === 'personal' ? { document: { hits: [own] } } : {} }))
    const { write, press, written } = open('', 'link', { scope: 'personal', projectId: null })
    await write('@Bauherren')
    await waitFor(() => expect(offered()[0]).toContain('Bauherrengespräch'))
    await press('Enter')
    expect(written()).toContain('[Bauherrengespräch]')
    cleanup()
    postSearch.mockClear()
    const { write: writeShared } = open('')
    await writeShared('@Bauherren')
    await waitFor(() => expect(postSearch).toHaveBeenCalled())
    expect(postSearch.mock.calls.map(([{ scope }]) => scope)).toEqual(['office'])
  })

  it('says that the search failed, and keeps what the shelf that answered found', async () => {
    const own = { kind: 'document', id: DOC, name: 'Bauherrengespräch', filename: 'Bauherrengespräch.md', isPage: true, title: null, projectName: null, shelf: 'personal' }
    postSearch.mockImplementation(async ({ scope }: { scope: string }) => {
      if (scope === 'office') throw new Error('429')
      return { sections: { document: { hits: [own] } } }
    })
    const { write } = open('', 'link', { scope: 'personal', projectId: null })
    await write('@Bauherren')
    await screen.findByText('Die Suche antwortet gerade nicht. Versuchen Sie es noch einmal.')
    expect(offered()[0]).toContain('Bauherrengespräch')
  })

  it('creates the page nobody has written yet', async () => {
    const { write, onCreate } = open('')
    await write('@Brandwand')
    await waitFor(() => expect(screen.queryByTestId('page-menu-create')).not.toBeNull())
    await act(async () => void fireEvent.click(screen.getByTestId('page-menu-create')))
    expect(onCreate).toHaveBeenCalledWith('Brandwand', { from: 1, to: 11 }, 'link')
  })
})

describe('Enter before anything was found', () => {
  const found = { sections: { document: { hits: [{ kind: 'document', id: DOC, name: 'Brandschutz', filename: 'Brandschutz.md', isPage: true, title: null, projectName: 'Schule' }] } } }
  const lines = (made: Editor): string[] => made.state.doc.children.map((line) => line.textContent)

  async function searching() {
    let answer = (_found: unknown): void => undefined
    postSearch.mockImplementation(() => new Promise((given) => (answer = given)))
    const page = open('')
    await page.write('@Brandsch')
    await waitFor(() => expect(postSearch).toHaveBeenCalled())
    await page.press('Enter')
    expect(lines(page.made)).toEqual(['@Brandsch'])
    return { ...page, answer: (given: unknown) => act(async () => answer(given)) }
  }

  it('takes the first hit when it arrives', async () => {
    const { answer, written } = await searching()
    await answer(found)
    expect(written()).toBe(`[Brandschutz](/app/projects/p1/files?doc=${DOC})`)
  })

  it('is a new line as soon as the person types on', async () => {
    const { made, press, write, answer } = await searching()
    await press('x')
    await write('x')
    await answer(found)
    expect(lines(made)).toEqual(['@Brandsch', 'x'])
  })

  it('is a new line, and no new page, when nothing is found', async () => {
    const { made, answer, onCreate } = await searching()
    await answer({ sections: {} })
    expect(lines(made)).toEqual(['@Brandsch', ''])
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('takes no hit that was found for fewer letters', async () => {
    postSearch.mockResolvedValue(found)
    const { made, write, press } = open('')
    await write('@Bra')
    await waitFor(() => expect(screen.queryByTestId(`page-menu-document-${DOC}`)).not.toBeNull())
    postSearch.mockReturnValue(new Promise(() => undefined))
    await write('ndwand')
    await press('Enter')
    expect(lines(made)).toEqual(['@Brandwand'])
  })
})

describe('naming oneself', () => {
  it('is offered like naming anyone else, and says who it is', async () => {
    const { write, written } = open('Anwesend:')
    await write(' @anna')
    expect(offered()).toContain('AMAnna MaierSie')
    await act(async () => void fireEvent.click(screen.getByTestId('page-menu-person-user_me')))
    expect(written()).toBe('Anwesend: :person[Anna Maier]{user="user_me"}')
  })

  it('comes after the colleagues, and only once', async () => {
    listAssignmentCandidates.mockResolvedValue([
      { userId: 'user_me', name: 'Anna Maier', profilePictureUrl: null },
      { userId: 'user_2', name: 'Anna Huber', profilePictureUrl: null },
    ])
    const { write } = open('')
    await write('@anna')
    await waitFor(() => expect(offered().slice(0, 2)).toEqual(['AHAnna Huber', 'AMAnna MaierSie']))
    expect(offered().filter((text) => text.includes('Anna Maier'))).toHaveLength(1)
  })

  it('goes by the address where nobody wrote a name yet', async () => {
    useAuth.mockReturnValue({ user: { id: 'user_me', name: null, email: 'anna@example.at' } })
    const { write } = open('')
    await write('@anna')
    expect(screen.getByTestId('page-menu-person-user_me').textContent).toContain('anna@example.at')
  })
})

describe('a date after an at sign', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z'), toFake: ['Date'] }))
  afterEach(() => void vi.useRealTimers())

  it('is offered above a new page and written out when picked', async () => {
    const { write, written } = open('Frist:')
    await write(' @15. Jänner')
    await waitFor(() => expect(groups()).toEqual(['page-menu-date-2027-01-15', 'page-menu-create']))
    await act(async () => void fireEvent.click(screen.getByTestId('page-menu-date-2027-01-15')))
    expect(written()).toBe('Frist: 15. Jänner 2027')
  })

  it('is found from the slash menu, which then lists nothing but days', async () => {
    const { host, write, press } = open('')
    await write('/dat')
    expect(offered()).toEqual([expect.stringMatching(/^Datum/), expect.stringMatching(/^Datei/)])
    await press('Enter')
    expect(host.pickFromList).toHaveBeenCalledWith({ from: 1, to: 5 }, 'date')
    cleanup()
    const days = open('', 'date')
    await days.write('@')
    expect(offered()).toEqual(['Heute23. Dezember 2026', 'Morgen24. Dezember 2026'])
    await days.write('xyz')
    expect(offered()).toEqual([])
    expect(screen.getByText('Zum Beispiel: Montag, 15.1. oder übermorgen')).toBeDefined()
  })
})

it.each([
  [true, '::page['],
  [false, '::file['],
])('puts a Markdown file in as a page card only where the server knows it for a page (%s)', async (isPage, card) => {
  postSearch.mockResolvedValue({ sections: { document: { hits: [{ kind: 'document', id: DOC, name: 'Bericht', filename: 'Bericht.md', title: null, projectName: 'Schule', isPage }] } } })
  const { write, written } = open('', 'card')
  await write('@Bericht')
  const found = await screen.findByTestId(`page-menu-document-${DOC}`)
  await act(async () => void fireEvent.click(found))
  expect(written()).toContain(card)
})

it('keeps both ends of a long name, where the numbers stand that tell two apart', async () => {
  const minutes = (count: number) => ({ kind: 'document', id: `d${count}`, name: `Baustellenbesprechung ${count}.md`, filename: `Baustellenbesprechung ${count}.md`, isPage: true, title: null, projectName: 'Schule' })
  postSearch.mockResolvedValue({ sections: { document: { hits: [minutes(7), minutes(8)] } } })
  const { write } = open('')
  await write('[[Baustellen')
  await waitFor(() => expect(screen.queryByTestId('page-menu-document-d8')).not.toBeNull())
  const ends = [7, 8].map((count) => screen.getByTestId(`page-menu-document-d${count}`).querySelector('[data-part=tail]')?.textContent)
  expect(ends).toEqual([expect.stringMatching(/ 7$/), expect.stringMatching(/ 8$/)])
})

it('names its list for a screen reader, and a browser agent picks from it like a person', async () => {
  const { write, written } = open('')
  await write('/')
  expect(screen.getByRole('listbox', { name: 'Bausteine' })).toBeDefined()
  const menu = agent.snapshot().find(({ component, offPage }) => component === 'trigger-menu' && !offPage)
  const chosen = await act(async () => agent.act({ steps: [{ ref: menu?.ref ?? '', action: 'choose', args: ['divider'] }] }))
  expect(chosen.error).toBeUndefined()
  expect(written()).toBe('---')
})
